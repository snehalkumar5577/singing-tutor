import { useCallback, useEffect, useRef, useState } from "react";
import { detectPitch } from "../pitch/yin";
import { describeFrequency, type NoteInfo } from "../pitch/notes";
import { NoiseFloor, rms } from "../pitch/noiseFloor";
import { PitchTracker } from "../pitch/tracker";
import { tuningFor, type Sensitivity } from "../pitch/sensitivity";

export type MicStatus = "idle" | "requesting" | "blocked" | "denied" | "running";

export interface HistoryPoint {
  time: number;
  /** Continuous MIDI number, or null while no pitch is detected. */
  midi: number | null;
}

export interface PitchSample {
  timeMs: number;
  midi: number | null;
}

export const HISTORY_SECONDS = 6;
const FRAME_SIZE = 4096;
// Pitch analysis runs at ~20 Hz rather than every animation frame.
const ANALYSIS_INTERVAL_MS = 45;
// Analysis frames without a pitch tolerated before showing "listening…", to avoid flicker.
const DROPOUT_FRAMES = 3;
const CONSTRAINED_AUDIO: MediaTrackConstraints = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: true,
};

function createAudioContext(): AudioContext {
  if (typeof window === "undefined") throw new Error("AudioContext is not supported");
  // Older iOS Safari exposes the constructor only under the webkit-prefixed name.
  const audioWindow = window as Window & {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  const Ctor = audioWindow.AudioContext ?? audioWindow.webkitAudioContext;
  if (!Ctor) throw new Error("AudioContext is not supported");
  return new Ctor();
}

function isConstraintRejection(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (typeof error !== "object" || error === null || !("name" in error)) return false;
  const { name } = error;
  return name === "OverconstrainedError" || name === "NotSupportedError" || name === "TypeError";
}

async function requestMicStream(
  mediaDevices: MediaDevices,
  isActive: () => boolean,
): Promise<MediaStream> {
  try {
    return await mediaDevices.getUserMedia({ audio: CONSTRAINED_AUDIO });
  } catch (error) {
    if (!isConstraintRejection(error) || !isActive()) throw error;
    return mediaDevices.getUserMedia({ audio: true });
  }
}

/**
 * Reads the microphone and reports the detected note each animation frame.
 * Pitch detection stays in ../pitch; this hook only wires audio to React.
 */
export function useMicPitch(
  saPitchClass: number,
  sensitivity: Sensitivity,
  onSample?: (sample: PitchSample) => void,
) {
  const [status, setStatus] = useState<MicStatus>("idle");
  const [note, setNote] = useState<NoteInfo | null>(null);
  const history = useRef<HistoryPoint[]>([]);
  const saRef = useRef(saPitchClass);
  saRef.current = saPitchClass;
  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;
  const onSampleRef = useRef(onSample);
  onSampleRef.current = onSample;
  // True from start() until stop()/unmount, including while getUserMedia is pending.
  const activeRef = useRef(false);
  // Generation token: bumping it invalidates any in-flight start().
  const runRef = useRef(0);
  const releaseRef = useRef<(() => void) | null>(null);
  const resumeRef = useRef<(() => Promise<void>) | null>(null);

  const stop = useCallback(() => {
    activeRef.current = false;
    runRef.current += 1;
    resumeRef.current = null;
    releaseRef.current?.();
    releaseRef.current = null;
    setNote((prev) => (prev === null ? prev : null));
    setStatus("idle");
  }, []);

  const resume = useCallback(async () => {
    await resumeRef.current?.();
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("denied");
      return;
    }
    if (activeRef.current) return;
    activeRef.current = true;
    const run = ++runRef.current;
    const isCurrent = () => run === runRef.current && activeRef.current;
    setStatus("requesting");

    // Create and resume the context synchronously inside the tap handler so
    // iOS Safari counts it as user-initiated before the async mic prompt.
    let ctx: AudioContext;
    try {
      ctx = createAudioContext();
      void ctx.resume().catch(() => {});
    } catch {
      activeRef.current = false;
      setStatus("denied");
      return;
    }

    let stream: MediaStream | null = null;
    let raf = 0;
    let released = false;
    let attached = false;
    const cleanup = () => {
      if (released) return;
      released = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      stream?.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => {});
      resumeRef.current = null;
    };
    releaseRef.current = cleanup;

    try {
      stream = await requestMicStream(navigator.mediaDevices, isCurrent);
    } catch {
      cleanup();
      if (run === runRef.current) {
        releaseRef.current = null;
        activeRef.current = false;
        setStatus("denied");
      }
      return;
    }

    // stop() or unmount happened while the permission prompt was open.
    if (!stream || !isCurrent()) {
      stream?.getTracks().forEach((t) => t.stop());
      void ctx.close().catch(() => {});
      return;
    }
    const micStream = stream;

    const attachGraph = () => {
      if (attached || released || !isCurrent()) return;
      attached = true;
      const analyser = ctx.createAnalyser();
      analyser.fftSize = FRAME_SIZE;
      // Band-pass to the singing range: removes rumble/hum below and hiss above.
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 65;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 2000;
      ctx.createMediaStreamSource(micStream).connect(highpass).connect(lowpass).connect(analyser);
      const noise = new NoiseFloor();
      const tracker = new PitchTracker();
      const frame = new Float32Array(FRAME_SIZE);
      history.current = [];

      const initialSensitivity = sensitivityRef.current;
      let cachedLevel = initialSensitivity.level;
      let cachedTolerance = initialSensitivity.tolerance;
      let tuning = tuningFor(initialSensitivity);
      noise.margin = tuning.margin;
      noise.minGate = tuning.minGate;

      let dropouts = DROPOUT_FRAMES;
      let lastAnalysisMs = Number.NEGATIVE_INFINITY;
      const tick = () => {
        raf = requestAnimationFrame(tick);
        const nowMs = performance.now();
        if (nowMs - lastAnalysisMs < ANALYSIS_INTERVAL_MS) return;
        lastAnalysisMs = nowMs;
        analyser.getFloatTimeDomainData(frame);
        const now = nowMs / 1000;
        const level = rms(frame);
        const sensitivity = sensitivityRef.current;
        if (sensitivity.level !== cachedLevel || sensitivity.tolerance !== cachedTolerance) {
          cachedLevel = sensitivity.level;
          cachedTolerance = sensitivity.tolerance;
          tuning = tuningFor(sensitivity);
          noise.margin = tuning.margin;
          noise.minGate = tuning.minGate;
        }
        const detected =
          level >= noise.gate
            ? detectPitch(frame, ctx.sampleRate, { silenceRms: 0, threshold: tuning.yinThreshold })
            : null;
        noise.update(level, detected !== null);
        const frequency = tracker.update(detected ? detected.frequency : null);
        const info = frequency !== null ? describeFrequency(frequency, saRef.current) : null;
        onSampleRef.current?.({ timeMs: nowMs, midi: info ? info.midi : null });
        if (info) {
          dropouts = 0;
          history.current.push({ time: now, midi: info.midi });
          setNote((prev) => {
            if (
              prev &&
              prev.nearestMidi === info.nearestMidi &&
              Math.round(prev.cents) === Math.round(info.cents) &&
              prev.semitonesAboveSa === info.semitonesAboveSa
            ) {
              return prev;
            }
            return info;
          });
        } else {
          dropouts++;
          history.current.push({ time: now, midi: null });
          if (dropouts >= DROPOUT_FRAMES) {
            setNote((prev) => (prev === null ? prev : null));
          }
        }
        const cutoff = now - HISTORY_SECONDS;
        while (history.current.length && history.current[0].time < cutoff) history.current.shift();
      };
      raf = requestAnimationFrame(tick);
      setStatus("running");
    };

    const begin = async () => {
      if (!isCurrent()) return;
      await ctx.resume().catch(() => {});
      if (!isCurrent()) return;
      if (ctx.state !== "running") {
        resumeRef.current = begin;
        setStatus("blocked");
        return;
      }
      resumeRef.current = null;
      attachGraph();
    };

    try {
      // Re-check after the mic prompt resolves: the context may still be
      // suspended if iOS interrupted it, so keep stream/context alive and
      // wait for an explicit resume() from a fresh tap.
      await ctx.resume().catch(() => {});
      if (!isCurrent()) return;
      if (ctx.state === "running") {
        attachGraph();
      } else {
        resumeRef.current = begin;
        setStatus("blocked");
      }
    } catch {
      cleanup();
      if (run === runRef.current) {
        releaseRef.current = null;
        activeRef.current = false;
        setStatus("denied");
      }
    }
  }, []);

  // Release audio without touching React state when the component unmounts.
  useEffect(
    () => () => {
      activeRef.current = false;
      runRef.current += 1;
      resumeRef.current = null;
      releaseRef.current?.();
      releaseRef.current = null;
    },
    [],
  );

  return { status, note, history, start, stop, resume };
}
