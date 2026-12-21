import { useEffect, useMemo, useRef, useState } from "react";
import type { PitchSample } from "../audio/useMicPitch";
import { ReferencePlayer } from "../audio/referenceTone";
import { sargamDevanagari, sargamName, westernName } from "../pitch/notes";
import {
  MELODIES,
  MelodySession,
  buildMelodyTargets,
  type Melody,
  type MelodySnapshot,
} from "../practice/melody";
import { ON_PITCH_CENTS } from "../practice/scoring";
import { CentsMeter } from "./CentsMeter";

interface Props {
  saPitchClass: number;
  saMidi: number;
  running: boolean;
  subscribeSample: (fn: (sample: PitchSample) => void) => () => void;
  onTargetMidi: (midi: number | null) => void;
}

function melodyChanged(prev: MelodySnapshot, next: MelodySnapshot): boolean {
  if (prev.index !== next.index || prev.done !== next.done) return true;
  if (prev.onPitch !== next.onPitch) return true;
  if (Math.round(prev.progress * 100) !== Math.round(next.progress * 100)) return true;
  if (prev.cents === null || next.cents === null) {
    if (prev.cents !== next.cents) return true;
  } else if (Math.round(prev.cents) !== Math.round(next.cents)) {
    return true;
  }
  if (prev.scores.length !== next.scores.length) return true;
  // Only finished notes affect the visible score colours; the active note's running
  // mean score updates every frame and does not need a React render.
  const completed = next.done ? next.scores.length : Math.max(0, next.index);
  for (let i = 0; i < completed; i++) {
    if (prev.scores[i] !== next.scores[i]) return true;
  }
  return false;
}

function scoreTone(score: number | null): string {
  if (score === null) return "";
  if (score >= 80) return "good";
  if (score >= 50) return "mid";
  return "off";
}

export function MelodyPanel({ saMidi, running, subscribeSample, onTargetMidi }: Props) {
  const [melodyId, setMelodyId] = useState<string>(MELODIES[0]?.id ?? "");
  const melody = useMemo<Melody>(
    () => MELODIES.find((m) => m.id === melodyId) ?? MELODIES[0]!,
    [melodyId],
  );
  const targets = useMemo(() => buildMelodyTargets(melody, saMidi), [melody, saMidi]);

  const [snapshot, setSnapshot] = useState<MelodySnapshot>(
    () => new MelodySession(melody, saMidi, { onPitchCents: ON_PITCH_CENTS }).snapshot,
  );
  const [started, setStarted] = useState(false);
  const startedRef = useRef(false);
  const sessionRef = useRef<MelodySession | null>(null);
  const lastReportedRef = useRef<MelodySnapshot | null>(null);
  const runningRef = useRef(running);
  runningRef.current = running;
  const playerRef = useRef<ReferencePlayer | null>(null);

  // A new melody, Sa, or mic state starts from a clean session.
  useEffect(() => {
    const session = new MelodySession(melody, saMidi, { onPitchCents: ON_PITCH_CENTS });
    sessionRef.current = session;
    startedRef.current = false;
    setStarted(false);
    const initial = session.snapshot;
    lastReportedRef.current = initial;
    setSnapshot(initial);
    return () => {
      if (sessionRef.current === session) {
        sessionRef.current = null;
        lastReportedRef.current = null;
      }
    };
  }, [melody, saMidi, running]);

  // Feed samples only while the mic is running and the singer has started.
  useEffect(
    () =>
      subscribeSample((sample) => {
        if (!runningRef.current || !startedRef.current) return;
        const session = sessionRef.current;
        if (!session) return;
        const prev = lastReportedRef.current;
        if (prev?.done) return;
        const next = session.update(sample.midi, sample.timeMs);
        if (prev && !melodyChanged(prev, next)) return;
        lastReportedRef.current = next;
        setSnapshot(next);
      }),
    [subscribeSample],
  );

  // The graph target follows the active note, and clears before start, on completion,
  // when the mic stops, and on unmount.
  useEffect(() => () => onTargetMidi(null), [onTargetMidi]);
  useEffect(() => {
    if (!running || !started || snapshot.done || snapshot.index < 0) {
      onTargetMidi(null);
      return;
    }
    const target = targets[snapshot.index];
    onTargetMidi(target ? target.midi : null);
  }, [running, started, snapshot.done, snapshot.index, targets, onTargetMidi]);

  useEffect(
    () => () => {
      playerRef.current?.close();
      playerRef.current = null;
    },
    [],
  );

  const playMelody = () => {
    if (!playerRef.current) playerRef.current = new ReferencePlayer();
    const beatMs = 60000 / melody.bpm;
    playerRef.current.playSequence(
      melody.notes.map((note) => ({
        midi: saMidi + note.semitone,
        durationMs: note.beats * beatMs,
      })),
      { gapMs: 30 },
    );
  };

  const startAlong = () => {
    if (!running) return;
    playerRef.current?.stop();
    const session = sessionRef.current;
    if (!session) return;
    session.reset();
    session.start(performance.now() + 2000);
    startedRef.current = true;
    setStarted(true);
    const initial = session.snapshot;
    lastReportedRef.current = initial;
    setSnapshot(initial);
  };

  const restart = () => {
    playerRef.current?.stop();
    const session = sessionRef.current;
    if (!session) return;
    session.reset();
    startedRef.current = false;
    setStarted(false);
    const initial = session.snapshot;
    lastReportedRef.current = initial;
    setSnapshot(initial);
  };

  const activeTarget =
    started && !snapshot.done && snapshot.index >= 0 ? targets[snapshot.index] : undefined;
  const dev = activeTarget ? sargamDevanagari(activeTarget.semitone) : null;

  let feedback: string;
  let feedbackTone: "muted" | "good" | "off";
  if (!running) {
    feedback = "Press Start singing above to sing along.";
    feedbackTone = "muted";
  } else if (!started) {
    feedback = "Press Start singing along when ready.";
    feedbackTone = "muted";
  } else if (snapshot.done) {
    feedback = "Melody complete";
    feedbackTone = "good";
  } else if (snapshot.index < 0) {
    feedback = "Get ready…";
    feedbackTone = "muted";
  } else if (snapshot.cents === null) {
    feedback = "Listening…";
    feedbackTone = "muted";
  } else if (snapshot.onPitch) {
    feedback = "On pitch";
    feedbackTone = "good";
  } else if (snapshot.cents < 0) {
    feedback = `Flat −${Math.round(Math.abs(snapshot.cents))} cents`;
    feedbackTone = "off";
  } else {
    feedback = `Sharp +${Math.round(snapshot.cents)} cents`;
    feedbackTone = "off";
  }

  const completedCount = snapshot.done ? melody.notes.length : Math.max(0, snapshot.index);
  const progressPct = Math.round(Math.max(0, Math.min(1, snapshot.progress)) * 100);

  return (
    <section className="panel melody" aria-label="Melody practice">
      <div className="panel-head">
        <h2 className="panel-title">Melody</h2>
        <button type="button" className="btn small" onClick={playMelody}>
          Hear melody
        </button>
      </div>

      <div className="melody-select" role="group" aria-label="Choose melody">
        {MELODIES.map((item) => (
          <label key={item.id} className={item.id === melody.id ? "chip on" : "chip"}>
            <input
              type="radio"
              name="melody"
              checked={item.id === melody.id}
              onChange={() => setMelodyId(item.id)}
            />
            {item.title}
          </label>
        ))}
      </div>

      <div className="melody-timeline-scroll">
        <div className="melody-timeline" role="list" aria-label="Melody notes">
          {melody.notes.map((note, i) => {
            const label = sargamDevanagari(note.semitone);
            const score = snapshot.scores[i] ?? null;
            const isCompleted = i < completedCount;
            const isActive = started && !snapshot.done && i === snapshot.index;
            const tone = isCompleted ? scoreTone(score) : "";
            return (
              <div
                key={i}
                role="listitem"
                aria-current={isActive ? "step" : undefined}
                className={`melody-note${isActive ? " active" : ""}${
                  isCompleted ? ` done ${tone}` : ""
                }${!isActive && !isCompleted ? " upcoming" : ""}`}
                style={{ flexGrow: note.beats, flexShrink: 1, flexBasis: 0, minWidth: 40 }}
              >
                <span className="melody-letter">
                  {label.letter}
                  {label.variant ? (label.variant === "komal" ? "♭" : "♯") : ""}
                </span>
                <span className="melody-sargam">{sargamName(note.semitone)}</span>
                {isCompleted && score !== null && <span className="melody-score">{score}</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="target-readout" aria-label="Current note">
        {activeTarget && dev ? (
          <>
            <div className="swara target-swara">
              <span>{dev.letter}</span>
              {dev.variant && (
                <sup className="variant" title={dev.variant}>
                  {dev.variant === "komal" ? "♭" : "♯"}
                </sup>
              )}
            </div>
            <div className="latin">
              <span className="latin-sargam">{sargamName(activeTarget.semitone)}</span>
              <span className="dot" />
              <span>
                {westernName(activeTarget.midi)}
                <span className="octave">{Math.floor(activeTarget.midi / 12) - 1}</span>
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="swara idle">{started && !snapshot.done ? "…" : "सा"}</div>
            <div className="latin muted">
              {snapshot.done
                ? "Melody complete"
                : started
                  ? "Get ready…"
                  : running
                    ? "Press Start singing along"
                    : "Press Start singing above"}
            </div>
          </>
        )}
      </div>

      <CentsMeter cents={snapshot.cents} />
      <p className={`feedback ${feedbackTone}`}>{feedback}</p>

      <div className="progress-bar" role="progressbar" aria-label="Melody progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progressPct}>
        <span style={{ width: `${progressPct}%` }} />
      </div>

      {!running && <p className="hint">Press Start singing above to use the mic and sing along.</p>}

      {snapshot.done ? (
        <div className="result">
          <p className="result-label">Accuracy</p>
          <p className="result-value">
            {snapshot.accuracy === null ? "–" : `${Math.round(snapshot.accuracy)}%`}
          </p>
          <div className="score-chips">
            {snapshot.scores.map((score, i) => {
              const note = melody.notes[i];
              return (
                <span key={i} className={`score-chip ${scoreTone(score)}`}>
                  <span className="score-chip-note">
                    {note ? sargamName(note.semitone) : i + 1}
                  </span>
                  <span className="score-chip-value">{score === null ? "–" : score}</span>
                </span>
              );
            })}
          </div>
          <button type="button" className="btn primary" onClick={startAlong} disabled={!running}>
            Sing again
          </button>
        </div>
      ) : (
        <div className="panel-actions">
          <button type="button" className="btn primary" onClick={startAlong} disabled={!running}>
            Start singing along
          </button>
          <button type="button" className="btn ghost" onClick={restart}>
            Restart
          </button>
        </div>
      )}

      <div className="sr-only" aria-live="polite">
        {snapshot.done
          ? `Melody complete. Accuracy ${Math.round(snapshot.accuracy ?? 0)} percent.`
          : ""}
      </div>
    </section>
  );
}
