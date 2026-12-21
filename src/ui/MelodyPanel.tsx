import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PitchSample } from "../audio/useMicPitch";
import { ReferencePlayer } from "../audio/referenceTone";
import {
  sargamDevanagari,
  sargamName,
  sargamOctaveMark,
  sargamWithOctave,
  westernName,
} from "../pitch/notes";
import {
  MELODIES,
  MelodySession,
  buildMelodyTargets,
  type Melody,
  type MelodySnapshot,
} from "../practice/melody";
import {
  loadHistory,
  recordAttempt,
  saveHistory,
  summarizeAttempts,
} from "../practice/history";
import {
  ON_PITCH_CENTS,
  describeOverallDeviation,
  formatSignedCents,
} from "../practice/scoring";
import type { TargetNote } from "../practice/exercises";
import { CentsMeter } from "./CentsMeter";

type FeedbackTone = "muted" | "good" | "off";

const LEAD_IN_MS = 2000;
const PREVIEW_GAP_MS = 30;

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
    if (prev.deviations[i] !== next.deviations[i]) return true;
  }
  return false;
}

function scoreTone(score: number | null): string {
  if (score === null) return "";
  if (score >= 80) return "good";
  if (score >= 50) return "mid";
  return "off";
}

function variantMark(variant: "komal" | "tivra" | null): string {
  if (variant === "komal") return "♭";
  if (variant === "tivra") return "♯";
  return "";
}

function targetAnnouncement(target: TargetNote): string {
  const octave = Math.floor(target.midi / 12) - 1;
  return `Target ${sargamName(target.semitone)}${sargamOctaveMark(target.semitone)}, ${westernName(target.midi)}${octave}`;
}

function formatHistoryLine(summary: {
  count: number;
  best: number | null;
  average: number | null;
}): string {
  if (summary.count === 0 || summary.best === null) return "";
  if (summary.count === 1) return `Best ${summary.best}% · 1 session`;
  const average = summary.average ?? summary.best;
  return `Best ${summary.best}% · ${summary.count} sessions · avg ${average}%`;
}

export const MelodyPanel = memo(function MelodyPanel({
  saMidi,
  running,
  subscribeSample,
  onTargetMidi,
}: Props) {
  const [melodyId, setMelodyId] = useState<string>(MELODIES[0]?.id ?? "");
  const melody = useMemo<Melody>(
    () => MELODIES.find((m) => m.id === melodyId) ?? MELODIES[0]!,
    [melodyId],
  );
  const targets = useMemo(() => buildMelodyTargets(melody, saMidi), [melody, saMidi]);
  const historyKey = `melody:${melody.id}:${saMidi}`;

  const [snapshot, setSnapshot] = useState<MelodySnapshot>(
    () => new MelodySession(melody, saMidi, { onPitchCents: ON_PITCH_CENTS }).snapshot,
  );
  const [started, setStarted] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [countIn, setCountIn] = useState<number | null>(null);
  const [historyLine, setHistoryLine] = useState("");
  const startedRef = useRef(false);
  const sessionRef = useRef<MelodySession | null>(null);
  const lastReportedRef = useRef<MelodySnapshot | null>(null);
  const runningRef = useRef(running);
  runningRef.current = running;
  const playerRef = useRef<ReferencePlayer | null>(null);
  const playingRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const leadInEndRef = useRef(0);
  const runRef = useRef(0);
  const savedRunRef = useRef(false);
  const [snapshotRun, setSnapshotRun] = useState(0);
  const melodyScrollRef = useRef<HTMLDivElement>(null);
  const noteRefs = useRef<(HTMLDivElement | null)[]>([]);

  const clearPreviewTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const stopPlayback = useCallback(() => {
    clearPreviewTimers();
    playerRef.current?.stop();
    playingRef.current = false;
    setPlaying(false);
    setPreviewIndex(null);
  }, [clearPreviewTimers]);

  const scheduleTimer = (fn: () => void, delayMs: number) => {
    const id = window.setTimeout(fn, delayMs);
    timersRef.current.push(id);
  };

  const finishPreview = () => {
    timersRef.current = [];
    playingRef.current = false;
    setPlaying(false);
    setPreviewIndex(null);
  };

  // A new melody, Sa, or mic state starts from a clean session.
  useEffect(() => {
    stopPlayback();
    leadInEndRef.current = 0;
    setCountIn(null);
    const run = ++runRef.current;
    savedRunRef.current = false;
    setHistoryLine("");
    const session = new MelodySession(melody, saMidi, { onPitchCents: ON_PITCH_CENTS });
    sessionRef.current = session;
    startedRef.current = false;
    setStarted(false);
    const initial = session.snapshot;
    lastReportedRef.current = initial;
    setSnapshotRun(run);
    setSnapshot(initial);
    return () => {
      if (sessionRef.current === session) {
        sessionRef.current = null;
        lastReportedRef.current = null;
      }
    };
  }, [melody, saMidi, running, stopPlayback]);

  // Record one attempt per completed run and show the stored practice history.
  useEffect(() => {
    if (!snapshot.done || snapshotRun !== runRef.current) return;
    const history = loadHistory();
    let nextHistory = history;
    if (!savedRunRef.current && snapshot.accuracy !== null) {
      savedRunRef.current = true;
      const sungNotes = snapshot.scores.filter((score) => score !== null).length;
      nextHistory = recordAttempt(history, historyKey, {
        at: Date.now(),
        accuracy: snapshot.accuracy,
        sungNotes,
        totalNotes: melody.notes.length,
      });
      saveHistory(nextHistory);
    }
    setHistoryLine(formatHistoryLine(summarizeAttempts(nextHistory[historyKey])));
  }, [snapshot, snapshotRun, historyKey, melody]);

  // Feed samples only while the mic is running, the singer has started, and no
  // reference preview is sounding.
  useEffect(
    () =>
      subscribeSample((sample) => {
        if (!runningRef.current || !startedRef.current || playingRef.current) return;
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

  // The graph target follows the active or previewed note, and clears before start,
  // on completion, when the mic stops, and on unmount.
  useEffect(() => () => onTargetMidi(null), [onTargetMidi]);
  useEffect(() => {
    if (previewIndex !== null) {
      const target = targets[previewIndex];
      onTargetMidi(target ? target.midi : null);
      return;
    }
    if (!running || !started || snapshot.done || snapshot.index < 0) {
      onTargetMidi(null);
      return;
    }
    const target = targets[snapshot.index];
    onTargetMidi(target ? target.midi : null);
  }, [previewIndex, running, started, snapshot.done, snapshot.index, targets, onTargetMidi]);

  useEffect(
    () => () => {
      clearPreviewTimers();
      playingRef.current = false;
      playerRef.current?.close();
      playerRef.current = null;
    },
    [clearPreviewTimers],
  );

  // Reset the timeline's horizontal scroll when the melody changes or restarts.
  useEffect(() => {
    if (melodyScrollRef.current) melodyScrollRef.current.scrollLeft = 0;
  }, [melody, saMidi, running]);

  // Visible count-in: tick while the lead-in is running so 3, 2, 1 stay in sync
  // with the session start time stored in leadInEndRef.
  useEffect(() => {
    if (!started || snapshot.done || snapshot.index >= 0) {
      setCountIn(null);
      return;
    }
    const stepMs = LEAD_IN_MS / 3;
    const update = () => {
      const remaining = leadInEndRef.current - performance.now();
      const next = Math.max(1, Math.min(3, Math.ceil(remaining / stepMs)));
      setCountIn((prev) => (prev === next ? prev : next));
    };
    update();
    const id = window.setInterval(update, 100);
    return () => window.clearInterval(id);
  }, [started, snapshot.done, snapshot.index]);

  const previewTarget = previewIndex !== null ? targets[previewIndex] : undefined;
  const sessionTarget =
    started && !snapshot.done && snapshot.index >= 0 ? targets[snapshot.index] : undefined;
  const activeTarget = previewTarget ?? sessionTarget;
  const dev = activeTarget ? sargamDevanagari(activeTarget.semitone) : null;
  const activeIndex =
    previewIndex !== null
      ? previewIndex
      : started && !snapshot.done && snapshot.index >= 0
        ? snapshot.index
        : null;

  // Keep the active note in view without ever moving the page.
  useEffect(() => {
    const container = melodyScrollRef.current;
    if (!container || activeIndex === null) return;
    const note = noteRefs.current[activeIndex];
    if (!note) return;
    const containerRect = container.getBoundingClientRect();
    const noteRect = note.getBoundingClientRect();
    const noteLeft = container.scrollLeft + (noteRect.left - containerRect.left);
    const maxLeft = Math.max(0, container.scrollWidth - container.clientWidth);
    const centered = noteLeft - (container.clientWidth - noteRect.width) / 2;
    const left = Math.max(0, Math.min(maxLeft, centered));
    const reduceMotion =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({
      left,
      top: container.scrollTop,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }, [activeIndex]);

  const playMelody = () => {
    if (playingRef.current) {
      stopPlayback();
      return;
    }
    if (melody.notes.length === 0) return;
    if (!playerRef.current) playerRef.current = new ReferencePlayer();
    const player = playerRef.current;
    const beatMs = 60000 / melody.bpm;
    const notes = melody.notes.map((note) => ({
      midi: saMidi + note.semitone,
      durationMs: note.beats * beatMs,
    }));
    playingRef.current = true;
    setPlaying(true);
    setPreviewIndex(0);
    const total = player.playSequence(notes, { gapMs: PREVIEW_GAP_MS });
    let cursor = 0;
    melody.notes.forEach((note, i) => {
      if (i > 0) scheduleTimer(() => setPreviewIndex(i), cursor);
      cursor += note.beats * beatMs + PREVIEW_GAP_MS;
    });
    scheduleTimer(finishPreview, total);
  };

  const startAlong = () => {
    if (!running) return;
    stopPlayback();
    const session = sessionRef.current;
    if (!session) return;
    const run = ++runRef.current;
    savedRunRef.current = false;
    setHistoryLine("");
    if (!playerRef.current) playerRef.current = new ReferencePlayer();
    const player = playerRef.current;
    player.playTick(false);
    session.reset();
    const startAt = performance.now() + LEAD_IN_MS;
    leadInEndRef.current = startAt;
    session.start(startAt);
    startedRef.current = true;
    setStarted(true);
    setCountIn(3);
    if (melodyScrollRef.current) melodyScrollRef.current.scrollLeft = 0;
    const initial = session.snapshot;
    lastReportedRef.current = initial;
    setSnapshotRun(run);
    setSnapshot(initial);
    scheduleTimer(() => player.playTick(false), LEAD_IN_MS / 3);
    scheduleTimer(() => player.playTick(true), (LEAD_IN_MS * 2) / 3);
  };

  const restart = () => {
    stopPlayback();
    const session = sessionRef.current;
    if (!session) return;
    const run = ++runRef.current;
    savedRunRef.current = false;
    setHistoryLine("");
    session.reset();
    startedRef.current = false;
    setStarted(false);
    setCountIn(null);
    leadInEndRef.current = 0;
    if (melodyScrollRef.current) melodyScrollRef.current.scrollLeft = 0;
    const initial = session.snapshot;
    lastReportedRef.current = initial;
    setSnapshotRun(run);
    setSnapshot(initial);
  };

  let feedback: string;
  let feedbackTone: FeedbackTone;
  if (playing) {
    feedback = "Playing...";
    feedbackTone = "muted";
  } else if (!running) {
    feedback = "Turn on the mic above to sing along.";
    feedbackTone = "muted";
  } else if (!started) {
    feedback = "Press Start singing along when ready.";
    feedbackTone = "muted";
  } else if (snapshot.done) {
    feedback = "Melody complete";
    feedbackTone = "good";
  } else if (snapshot.index < 0) {
    feedback = countIn === null ? "Get ready..." : `Starting in ${countIn}...`;
    feedbackTone = "muted";
  } else if (snapshot.cents === null) {
    feedback = "Listening...";
    feedbackTone = "muted";
  } else if (snapshot.onPitch) {
    feedback = "On pitch";
    feedbackTone = "good";
  } else if (snapshot.cents < 0) {
    feedback = `Flat -${Math.round(Math.abs(snapshot.cents))} cents`;
    feedbackTone = "off";
  } else {
    feedback = `Sharp +${Math.round(snapshot.cents)} cents`;
    feedbackTone = "off";
  }

  // Coarse live feedback: only changes on state transitions, never every cents frame.
  let liveFeedback: string;
  if (playing) {
    liveFeedback = "Playing reference melody.";
  } else if (!running) {
    liveFeedback = "Turn on the mic above to sing along.";
  } else if (!started) {
    liveFeedback = "Press Start singing along when ready.";
  } else if (snapshot.done) {
    liveFeedback =
      snapshot.accuracy === null
        ? "Melody complete."
        : `Melody complete. Accuracy ${Math.round(snapshot.accuracy)} percent.`;
  } else if (snapshot.index < 0) {
    liveFeedback = countIn === null ? "Get ready" : `Starting in ${countIn}...`;
  } else if (snapshot.cents === null) {
    liveFeedback = "Listening";
  } else if (snapshot.onPitch) {
    liveFeedback = "On pitch";
  } else {
    liveFeedback = snapshot.cents < 0 ? "Flat" : "Sharp";
  }

  const targetLive = activeTarget ? targetAnnouncement(activeTarget) : "";
  const completedCount = snapshot.done ? melody.notes.length : Math.max(0, snapshot.index);
  const sungCount = snapshot.scores.filter((score) => score !== null).length;
  const progressPct = Math.round(Math.max(0, Math.min(1, snapshot.progress)) * 100);
  const overallDeviation = snapshot.done ? describeOverallDeviation(snapshot.deviations) : "";

  return (
    <section className="panel melody" aria-label="Melody practice">
      <div className="panel-head">
        <h2 className="panel-title">Melody</h2>
        <button
          type="button"
          className="btn small"
          onClick={playMelody}
          aria-pressed={playing}
        >
          {playing ? "Stop" : "Hear melody"}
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

      <div
        className="melody-timeline-scroll"
        ref={melodyScrollRef}
        tabIndex={0}
        role="region"
        aria-label="Melody notes timeline"
      >
        <div className="melody-timeline" role="list" aria-label="Melody notes">
          {melody.notes.map((note, i) => {
            const label = sargamDevanagari(note.semitone);
            const score = snapshot.scores[i] ?? null;
            const isCompleted = i < completedCount;
            const isActive = activeIndex === i;
            const classes = ["melody-note"];
            if (isActive) {
              classes.push("active");
            } else if (isCompleted) {
              classes.push("done");
              const tone = scoreTone(score);
              if (tone) classes.push(tone);
            } else {
              classes.push("upcoming");
            }
            return (
              <div
                key={i}
                ref={(el) => {
                  noteRefs.current[i] = el;
                }}
                role="listitem"
                aria-current={isActive ? "step" : undefined}
                className={classes.join(" ")}
                style={{ flexGrow: note.beats }}
              >
                <span className="melody-letter" lang="hi">
                  {label.letter}
                  {label.variant ? variantMark(label.variant) : ""}
                </span>
                <span className="melody-sargam">{sargamWithOctave(note.semitone)}</span>
                {isCompleted && score !== null && <span className="melody-score">{score}</span>}
              </div>
            );
          })}
        </div>
      </div>

      <div className="target-readout" role="group" aria-label="Current note">
        <span className="readout-label">{snapshot.done ? "Result" : "Target"}</span>
        {activeTarget && dev ? (
          <>
            <div className="swara target-swara">
              <span lang="hi">{dev.letter}</span>
              {dev.variant && (
                <sup className="variant" title={dev.variant}>
                  {variantMark(dev.variant)}
                </sup>
              )}
            </div>
            <div className="latin">
              <span className="latin-sargam">{sargamWithOctave(activeTarget.semitone)}</span>
              <span className="dot" />
              <span>
                {westernName(activeTarget.midi)}
                <span className="octave">{Math.floor(activeTarget.midi / 12) - 1}</span>
              </span>
            </div>
          </>
        ) : (
          <>
            <div className="swara idle">
              {started && !snapshot.done ? "…" : <span lang="hi">सा</span>}
            </div>
            <div className="latin muted">
              {snapshot.done ? "Finished" : started ? "Get ready…" : "First note"}
            </div>
          </>
        )}
      </div>

      <CentsMeter cents={playing ? null : snapshot.cents} />
      <p className={`feedback ${feedbackTone}`}>{feedback}</p>

      <div
        className="progress-bar"
        role="progressbar"
        aria-label="Melody progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progressPct}
      >
        <span style={{ width: `${progressPct}%` }} />
      </div>

      {snapshot.done ? (
        <div className="result">
          <p className="result-label">Accuracy</p>
          <p className="result-value">
            {snapshot.accuracy === null ? "–" : `${Math.round(snapshot.accuracy)}%`}
          </p>
          {overallDeviation ? (
            <p className="result-summary">Overall {overallDeviation}</p>
          ) : (
            <p className="result-summary">No voice detected</p>
          )}
          <p className="result-meta">
            {sungCount} of {melody.notes.length} notes sung
          </p>
          {historyLine && <p className="history-line">{historyLine}</p>}
          <div className="score-chips">
            {snapshot.scores.map((score, i) => {
              const note = melody.notes[i];
              const label = note ? sargamDevanagari(note.semitone) : null;
              const deviation = snapshot.deviations[i] ?? null;
              return (
                <span key={i} className={`score-chip ${scoreTone(score)}`}>
                  <span className="score-chip-note">
                    {note && label ? (
                      <>
                        <span lang="hi">
                          {label.letter}
                          {label.variant ? variantMark(label.variant) : ""}
                        </span>{" "}
                        {sargamWithOctave(note.semitone)}
                      </>
                    ) : (
                      i + 1
                    )}
                  </span>
                  <span className="score-chip-value">{score === null ? "–" : score}</span>
                  {deviation !== null && (
                    <span className="score-chip-cents">{formatSignedCents(deviation)}</span>
                  )}
                </span>
              );
            })}
          </div>
          <button type="button" className="btn primary" onClick={startAlong} disabled={!running}>
            Try again
          </button>
        </div>
      ) : (
        <div className="panel-actions">
          <button type="button" className="btn primary" onClick={startAlong} disabled={!running}>
            Start singing along
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={restart}
            disabled={!started && !snapshot.done}
          >
            Restart
          </button>
        </div>
      )}

      <div className="sr-only" aria-live="polite">
        <span>{targetLive}</span> <span>{liveFeedback}</span>
      </div>
    </section>
  );
});
