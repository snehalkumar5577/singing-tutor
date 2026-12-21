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
  ALL_SWARAS,
  ExerciseSession,
  SCALES,
  buildNoteExercise,
  buildScaleExercise,
  type ExerciseSnapshot,
  type TargetNote,
} from "../practice/exercises";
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
import { CentsMeter } from "./CentsMeter";

type ExerciseKind = "note" | "scale";
type FeedbackTone = "muted" | "good" | "off";

const PREVIEW_NOTE_MS = 550;
const PREVIEW_SINGLE_MS = 700;
const PREVIEW_GAP_MS = 60;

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
  for (let i = 0; i < next.scores.length; i++) {
    if (prev.deviations[i] !== next.deviations[i]) return true;
  }
  if (prev.cents === null || next.cents === null) return prev.cents !== next.cents;
  return Math.round(prev.cents) !== Math.round(next.cents);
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

export const ExercisePanel = memo(function ExercisePanel({
  saMidi,
  running,
  subscribeSample,
  onTargetMidi,
}: Props) {
  const [kind, setKind] = useState<ExerciseKind>("note");
  const [swara, setSwara] = useState<number>(ALL_SWARAS[0] ?? 0);
  const [scaleId, setScaleId] = useState<string>(SCALES[0]?.id ?? "");
  const [playing, setPlaying] = useState(false);
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [historyLine, setHistoryLine] = useState("");

  const scale = useMemo(() => SCALES.find((s) => s.id === scaleId) ?? SCALES[0]!, [scaleId]);
  const targets = useMemo(
    () => (kind === "note" ? buildNoteExercise(saMidi, swara) : buildScaleExercise(saMidi, scale)),
    [kind, saMidi, swara, scale],
  );
  const historyKey = `exercise:${kind}:${kind === "note" ? swara : scaleId}:${saMidi}`;

  const [snapshot, setSnapshot] = useState<ExerciseSnapshot>(
    () => new ExerciseSession(targets, { onPitchCents: ON_PITCH_CENTS }).snapshot,
  );
  const sessionRef = useRef<ExerciseSession | null>(null);
  const lastReportedRef = useRef<ExerciseSnapshot | null>(null);
  const runningRef = useRef(running);
  runningRef.current = running;
  const playerRef = useRef<ReferencePlayer | null>(null);
  const playingRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const runRef = useRef(0);
  const savedRunRef = useRef(false);
  const [snapshotRun, setSnapshotRun] = useState(0);
  const scaleScrollRef = useRef<HTMLDivElement>(null);
  const scaleNoteRefs = useRef<(HTMLDivElement | null)[]>([]);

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

  // Create a fresh session whenever the exercise changes or the mic stops/starts.
  useEffect(() => {
    stopPlayback();
    const run = ++runRef.current;
    savedRunRef.current = false;
    setHistoryLine("");
    const session = new ExerciseSession(targets, { onPitchCents: ON_PITCH_CENTS });
    sessionRef.current = session;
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
  }, [targets, running, stopPlayback]);

  // Record one attempt per completed run and show the stored practice history.
  useEffect(() => {
    if (snapshot.status !== "complete" || snapshotRun !== runRef.current) return;
    const history = loadHistory();
    let nextHistory = history;
    if (!savedRunRef.current && snapshot.accuracy !== null) {
      savedRunRef.current = true;
      nextHistory = recordAttempt(history, historyKey, {
        at: Date.now(),
        accuracy: snapshot.accuracy,
        sungNotes: snapshot.scores.length,
        totalNotes: targets.length,
      });
      saveHistory(nextHistory);
    }
    setHistoryLine(formatHistoryLine(summarizeAttempts(nextHistory[historyKey])));
  }, [snapshot, snapshotRun, historyKey, targets]);

  // Feed mic samples straight into the session; only meaningful changes reach React.
  useEffect(
    () =>
      subscribeSample((sample) => {
        if (!runningRef.current || playingRef.current) return;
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
    if (previewIndex !== null) {
      const target = targets[previewIndex];
      onTargetMidi(target ? target.midi : null);
      return;
    }
    if (!running || snapshot.status !== "active") {
      onTargetMidi(null);
      return;
    }
    const target = targets[snapshot.currentIndex];
    onTargetMidi(target ? target.midi : null);
  }, [previewIndex, running, snapshot.status, snapshot.currentIndex, targets, onTargetMidi]);

  useEffect(
    () => () => {
      clearPreviewTimers();
      playingRef.current = false;
      playerRef.current?.close();
      playerRef.current = null;
    },
    [clearPreviewTimers],
  );

  // Reset the mini timeline's horizontal scroll when the exercise changes or restarts.
  useEffect(() => {
    if (scaleScrollRef.current) scaleScrollRef.current.scrollLeft = 0;
  }, [targets, running]);

  const previewTarget = previewIndex !== null ? targets[previewIndex] : undefined;
  const currentIndex = Math.min(snapshot.currentIndex, Math.max(0, targets.length - 1));
  const activeTarget = snapshot.status === "active" ? targets[currentIndex] : undefined;
  const currentTarget = previewTarget ?? activeTarget;
  const dev = currentTarget ? sargamDevanagari(currentTarget.semitone) : null;
  const activeIndex =
    previewIndex !== null
      ? previewIndex
      : snapshot.status === "active"
        ? currentIndex
        : null;

  // Keep the active scale note in view without ever moving the page.
  useEffect(() => {
    const container = scaleScrollRef.current;
    if (!container || activeIndex === null) return;
    const note = scaleNoteRefs.current[activeIndex];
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

  const resetSessionHold = () => {
    const session = sessionRef.current;
    if (!session) return;
    const next = session.update(null, performance.now());
    const prev = lastReportedRef.current;
    if (prev && !exerciseChanged(prev, next)) return;
    lastReportedRef.current = next;
    setSnapshot(next);
  };

  const playTarget = () => {
    if (playingRef.current) {
      stopPlayback();
      return;
    }
    const firstTarget = targets[0];
    if (!firstTarget) return;
    if (!playerRef.current) playerRef.current = new ReferencePlayer();
    const player = playerRef.current;
    resetSessionHold();
    playingRef.current = true;
    setPlaying(true);
    setPreviewIndex(0);

    if (targets.length === 1) {
      player.playNote(firstTarget.midi, PREVIEW_SINGLE_MS);
      scheduleTimer(finishPreview, PREVIEW_SINGLE_MS);
      return;
    }

    const notes = targets.map((target) => ({
      midi: target.midi,
      durationMs: PREVIEW_NOTE_MS,
    }));
    const total = player.playSequence(notes, { gapMs: PREVIEW_GAP_MS });
    for (let i = 1; i < targets.length; i++) {
      scheduleTimer(() => setPreviewIndex(i), i * (PREVIEW_NOTE_MS + PREVIEW_GAP_MS));
    }
    scheduleTimer(finishPreview, total);
  };

  const restart = () => {
    stopPlayback();
    if (scaleScrollRef.current) scaleScrollRef.current.scrollLeft = 0;
    const session = sessionRef.current;
    if (!session) return;
    const run = ++runRef.current;
    savedRunRef.current = false;
    setHistoryLine("");
    session.reset();
    const next = session.snapshot;
    lastReportedRef.current = next;
    setSnapshotRun(run);
    setSnapshot(next);
  };

  let feedback: string;
  let feedbackTone: FeedbackTone;
  if (playing) {
    feedback = "Playing...";
    feedbackTone = "muted";
  } else if (!running) {
    feedback = "Turn on the mic above to begin.";
    feedbackTone = "muted";
  } else if (snapshot.cents === null) {
    feedback = "Listening...";
    feedbackTone = "muted";
  } else if (snapshot.onPitch) {
    feedback = snapshot.holdProgress >= 1 ? "On pitch" : "On pitch - keep holding";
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
    liveFeedback = "Playing reference tone.";
  } else if (!running) {
    liveFeedback = "Turn on the mic above to begin.";
  } else if (snapshot.status === "complete") {
    liveFeedback =
      snapshot.accuracy === null
        ? "Exercise complete."
        : `Exercise complete. Accuracy ${Math.round(snapshot.accuracy)} percent.`;
  } else if (snapshot.cents === null) {
    liveFeedback = "Listening";
  } else if (snapshot.onPitch) {
    liveFeedback = snapshot.holdProgress >= 1 ? "On pitch" : "On pitch - keep holding";
  } else {
    liveFeedback = snapshot.cents < 0 ? "Flat" : "Sharp";
  }

  const targetLive = currentTarget ? targetAnnouncement(currentTarget) : "";
  const holdPct = Math.round(Math.max(0, Math.min(1, snapshot.holdProgress)) * 100);
  const overallDeviation =
    snapshot.status === "complete" ? describeOverallDeviation(snapshot.deviations) : "";

  return (
    <section className="panel exercise" aria-label="Exercise">
      <div className="panel-head">
        <h2 className="panel-title">Exercise</h2>
        <button
          type="button"
          className="btn small"
          onClick={playTarget}
          aria-pressed={playing}
        >
          {playing ? "Stop" : "Hear target"}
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
          {ALL_SWARAS.map((semitone) => {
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
                <span className="chip-deva" lang="hi">
                  {label.letter}
                  {label.variant && (
                    <sup className="chip-variant" aria-hidden="true">
                      {variantMark(label.variant)}
                    </sup>
                  )}
                </span>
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

      {targets.length > 1 && (
        <div
          className="melody-timeline-scroll"
          ref={scaleScrollRef}
          tabIndex={0}
          role="region"
          aria-label="Scale notes timeline"
        >
          <div className="melody-timeline" role="list" aria-label="Scale notes">
            {targets.map((target, i) => {
              const label = sargamDevanagari(target.semitone);
              const score = i < snapshot.scores.length ? (snapshot.scores[i] ?? null) : null;
              const isActive = activeIndex === i;
              const isCompleted = i < snapshot.scores.length;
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
                    scaleNoteRefs.current[i] = el;
                  }}
                  role="listitem"
                  aria-current={isActive ? "step" : undefined}
                  className={classes.join(" ")}
                  style={{ flexGrow: 1 }}
                >
                  <span className="melody-letter" lang="hi">
                    {label.letter}
                    {label.variant ? variantMark(label.variant) : ""}
                  </span>
                  <span className="melody-sargam">{sargamWithOctave(target.semitone)}</span>
                  {isCompleted && score !== null && (
                    <span className="melody-score">{score}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {snapshot.status === "complete" ? (
        <div className="result">
          <p className="result-label">Accuracy</p>
          <p className="result-value">
            {snapshot.accuracy === null ? "–" : `${Math.round(snapshot.accuracy)}%`}
          </p>
          {overallDeviation && (
            <p className="result-summary">Overall {overallDeviation}</p>
          )}
          {historyLine && <p className="history-line">{historyLine}</p>}
          <div className="score-chips">
            {snapshot.scores.map((score, i) => {
              const target = targets[i];
              const label = target ? sargamDevanagari(target.semitone) : null;
              const deviation = snapshot.deviations[i] ?? null;
              return (
                <span key={i} className={`score-chip ${scoreTone(score)}`}>
                  <span className="score-chip-note">
                    {target && label ? (
                      <>
                        <span lang="hi">
                          {label.letter}
                          {label.variant ? variantMark(label.variant) : ""}
                        </span>{" "}
                        {sargamWithOctave(target.semitone)}
                      </>
                    ) : (
                      i + 1
                    )}
                  </span>
                  <span className="score-chip-value">{score}</span>
                  {deviation !== null && (
                    <span className="score-chip-cents">{formatSignedCents(deviation)}</span>
                  )}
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
          <div className="target-readout" role="group" aria-label="Target note">
            {currentTarget && dev ? (
              <>
                <span className="readout-label">Target</span>
                <div className="swara target-swara">
                  <span lang="hi">{dev.letter}</span>
                  {dev.variant && (
                    <sup className="variant" title={dev.variant}>
                      {variantMark(dev.variant)}
                    </sup>
                  )}
                </div>
                <div className="latin">
                  <span className="latin-sargam">{sargamWithOctave(currentTarget.semitone)}</span>
                  <span className="dot" />
                  <span>
                    {westernName(currentTarget.midi)}
                    <span className="octave">{Math.floor(currentTarget.midi / 12) - 1}</span>
                  </span>
                </div>
              </>
            ) : null}
          </div>
          <CentsMeter cents={playing ? null : snapshot.cents} />
          <p className={`feedback ${feedbackTone}`}>{feedback}</p>
          <div className="hold-row">
            <span className="hold-label">Hold</span>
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
            {targets.length > 1 && (
              <span className="note-count">
                Note {Math.min(snapshot.currentIndex + 1, targets.length)} of {targets.length}
              </span>
            )}
          </div>
          <div className="panel-actions">
            <button type="button" className="btn ghost" onClick={restart} disabled={!running}>
              Restart
            </button>
          </div>
        </>
      )}

      <div className="sr-only" aria-live="polite">
        <span>{targetLive}</span> <span>{liveFeedback}</span>
      </div>
    </section>
  );
});
