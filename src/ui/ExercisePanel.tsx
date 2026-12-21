import { useEffect, useMemo, useRef, useState } from "react";
import type { PitchSample } from "../audio/useMicPitch";
import { ReferencePlayer } from "../audio/referenceTone";
import { sargamDevanagari, sargamName, westernName } from "../pitch/notes";
import {
  ExerciseSession,
  SCALES,
  SHUDDHA_SWARAS,
  buildNoteExercise,
  buildScaleExercise,
  type ExerciseSnapshot,
} from "../practice/exercises";
import { ON_PITCH_CENTS } from "../practice/scoring";
import { CentsMeter } from "./CentsMeter";

type ExerciseKind = "note" | "scale";

interface Props {
  saPitchClass: number;
  saMidi: number;
  running: boolean;
  subscribeSample: (fn: (sample: PitchSample) => void) => () => void;
  onTargetMidi: (midi: number | null) => void;
}

function exerciseChanged(prev: ExerciseSnapshot, next: ExerciseSnapshot): boolean {
  if (prev.currentIndex !== next.currentIndex || prev.status !== next.status) return true;
  if (prev.scores.length !== next.scores.length) return true;
  if (prev.onPitch !== next.onPitch) return true;
  if (Math.round(prev.holdProgress * 100) !== Math.round(next.holdProgress * 100)) return true;
  if (prev.cents === null || next.cents === null) return prev.cents !== next.cents;
  return Math.round(prev.cents) !== Math.round(next.cents);
}

function scoreTone(score: number | null): string {
  if (score === null) return "";
  if (score >= 80) return "good";
  if (score >= 50) return "mid";
  return "off";
}

export function ExercisePanel({ saMidi, running, subscribeSample, onTargetMidi }: Props) {
  const [kind, setKind] = useState<ExerciseKind>("note");
  const [swara, setSwara] = useState<number>(SHUDDHA_SWARAS[0] ?? 0);
  const [scaleId, setScaleId] = useState<string>(SCALES[0]?.id ?? "");

  const scale = useMemo(() => SCALES.find((s) => s.id === scaleId) ?? SCALES[0]!, [scaleId]);
  const targets = useMemo(
    () => (kind === "note" ? buildNoteExercise(saMidi, swara) : buildScaleExercise(saMidi, scale)),
    [kind, saMidi, swara, scale],
  );

  const [snapshot, setSnapshot] = useState<ExerciseSnapshot>(
    () => new ExerciseSession(targets, { onPitchCents: ON_PITCH_CENTS }).snapshot,
  );
  const sessionRef = useRef<ExerciseSession | null>(null);
  const lastReportedRef = useRef<ExerciseSnapshot | null>(null);
  const runningRef = useRef(running);
  runningRef.current = running;
  const playerRef = useRef<ReferencePlayer | null>(null);

  // Create a fresh session whenever the exercise changes or the mic stops/starts.
  useEffect(() => {
    const session = new ExerciseSession(targets, { onPitchCents: ON_PITCH_CENTS });
    sessionRef.current = session;
    const initial = session.snapshot;
    lastReportedRef.current = initial;
    setSnapshot(initial);
    return () => {
      if (sessionRef.current === session) {
        sessionRef.current = null;
        lastReportedRef.current = null;
      }
    };
  }, [targets, running]);

  // Feed mic samples straight into the session; only meaningful changes reach React.
  useEffect(
    () =>
      subscribeSample((sample) => {
        if (!runningRef.current) return;
        const session = sessionRef.current;
        if (!session) return;
        const next = session.update(sample.midi, sample.timeMs);
        const prev = lastReportedRef.current;
        if (prev && !exerciseChanged(prev, next)) return;
        lastReportedRef.current = next;
        setSnapshot(next);
      }),
    [subscribeSample],
  );

  // Tell the graph which pitch to draw as the target.
  useEffect(() => () => onTargetMidi(null), [onTargetMidi]);
  useEffect(() => {
    if (!running || snapshot.status !== "active") {
      onTargetMidi(null);
      return;
    }
    const target = targets[snapshot.currentIndex];
    onTargetMidi(target ? target.midi : null);
  }, [running, snapshot.status, snapshot.currentIndex, targets, onTargetMidi]);

  useEffect(
    () => () => {
      playerRef.current?.close();
      playerRef.current = null;
    },
    [],
  );

  const playTarget = () => {
    if (!playerRef.current) playerRef.current = new ReferencePlayer();
    const player = playerRef.current;
    if (targets.length === 1) {
      player.playNote(targets[0].midi, 700);
    } else {
      player.playSequence(
        targets.map((t) => ({ midi: t.midi, durationMs: 550 })),
        { gapMs: 60 },
      );
    }
  };

  const restart = () => {
    playerRef.current?.stop();
    const session = sessionRef.current;
    if (!session) return;
    session.reset();
    const next = session.snapshot;
    lastReportedRef.current = next;
    setSnapshot(next);
  };

  let feedback: string;
  let feedbackTone: "muted" | "good" | "off";
  if (!running) {
    feedback = "Press Start singing to begin.";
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

  const currentIndex = Math.min(snapshot.currentIndex, Math.max(0, targets.length - 1));
  const currentTarget =
    snapshot.status === "active" ? targets[currentIndex] : targets[targets.length - 1];
  const dev = currentTarget ? sargamDevanagari(currentTarget.semitone) : null;
  const holdPct = Math.round(Math.max(0, Math.min(1, snapshot.holdProgress)) * 100);

  return (
    <section className="panel exercise" aria-label="Exercise">
      <div className="panel-head">
        <h2 className="panel-title">Exercise</h2>
        <button type="button" className="btn small" onClick={playTarget}>
          Hear target
        </button>
      </div>

      <div className="segmented" role="group" aria-label="Exercise type">
        <button
          type="button"
          className={`seg${kind === "note" ? " on" : ""}`}
          aria-pressed={kind === "note"}
          onClick={() => setKind("note")}
        >
          Single note
        </button>
        <button
          type="button"
          className={`seg${kind === "scale" ? " on" : ""}`}
          aria-pressed={kind === "scale"}
          onClick={() => setKind("scale")}
        >
          Scale
        </button>
      </div>

      {kind === "note" ? (
        <div className="swara-grid" role="group" aria-label="Target swara">
          {SHUDDHA_SWARAS.map((semitone) => {
            const label = sargamDevanagari(semitone);
            const on = swara === semitone;
            return (
              <button
                key={semitone}
                type="button"
                className={`chip swara-chip${on ? " on" : ""}`}
                aria-pressed={on}
                onClick={() => setSwara(semitone)}
              >
                <span className="chip-deva">{label.letter}</span>
                <span className="chip-label">{sargamName(semitone)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="scale-grid" role="group" aria-label="Scale">
          {SCALES.map((item) => {
            const on = item.id === scale.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`chip scale-chip${on ? " on" : ""}`}
                aria-pressed={on}
                onClick={() => setScaleId(item.id)}
              >
                {item.name}
              </button>
            );
          })}
        </div>
      )}

      {snapshot.status === "complete" ? (
        <div className="result">
          <p className="result-label">Accuracy</p>
          <p className="result-value">
            {snapshot.accuracy === null ? "–" : `${Math.round(snapshot.accuracy)}%`}
          </p>
          <div className="score-chips">
            {snapshot.scores.map((score, i) => {
              const target = targets[i];
              return (
                <span key={i} className={`score-chip ${scoreTone(score)}`}>
                  <span className="score-chip-note">
                    {target ? sargamName(target.semitone) : i + 1}
                  </span>
                  <span className="score-chip-value">{score}</span>
                </span>
              );
            })}
          </div>
          <button type="button" className="btn primary" onClick={restart}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <div className="target-readout" aria-label="Target note">
            {currentTarget && dev ? (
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
                  <span className="latin-sargam">{sargamName(currentTarget.semitone)}</span>
                  <span className="dot" />
                  <span>
                    {westernName(currentTarget.midi)}
                    <span className="octave">{Math.floor(currentTarget.midi / 12) - 1}</span>
                  </span>
                </div>
              </>
            ) : null}
          </div>
          <CentsMeter cents={snapshot.cents} />
          <p className={`feedback ${feedbackTone}`}>{feedback}</p>
          <div className="hold-row">
            <div
              className="hold-bar"
              role="progressbar"
              aria-label="Hold progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={holdPct}
            >
              <span style={{ width: `${holdPct}%` }} />
            </div>
            <span className="note-count">
              Note {Math.min(snapshot.currentIndex + 1, targets.length)} of {targets.length}
            </span>
          </div>
          <div className="panel-actions">
            <button type="button" className="btn ghost" onClick={restart}>
              Restart
            </button>
          </div>
        </>
      )}

      <div className="sr-only" aria-live="polite">
        {snapshot.status === "complete"
          ? `Exercise complete. Accuracy ${Math.round(snapshot.accuracy ?? 0)} percent.`
          : ""}
      </div>
    </section>
  );
}
