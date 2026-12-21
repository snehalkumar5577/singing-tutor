import { useCallback, useEffect, useRef, useState } from "react";
import { detectPitch } from "../pitch/yin";
import { describeFrequency, type NoteInfo } from "../pitch/notes";
import { NoiseFloor, rms } from "../pitch/noiseFloor";
import { PitchTracker } from "../pitch/tracker";
import { tuningFor, type Sensitivity } from "../pitch/sensitivity";

export type MicStatus = "idle" | "requesting" | "denied" | "running";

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
// Frames without a pitch tolerated before showing "listening…", to avoid flicker.
const DROPOUT_FRAMES = 6;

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

  const stop = useCallback(() => {
    activeRef.current = false;
    runRef.current += 1;
    releaseRef.current?.();
    releaseRef.current = null;
    setNote((prev) => (prev === null ? prev : null));
    setStatus("idle");
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("denied");
      return;
    }
    if (activeRef.current) return;
    activeRef.current = true;
    const run = ++runRef.current;
    setStatus("requesting");

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
      });
    } catch {
      if (run === runRef.current) {
        activeRef.current = false;
        setStatus("denied");
      }
      return;
    }

    // stop() or unmount happened while the permission prompt was open.
    if (run !== runRef.current || !activeRef.current) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    let context: AudioContext | null = null;
    let raf = 0;
    try {
      const ctx = new AudioContext();
      context = ctx;
      // iOS Safari can start the context suspended even after a tap.
      await ctx.resume().catch(() => {});
      if (run !== runRef.current || !activeRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => {});
        return;
      }

      const analyser = ctx.createAnalyser();
      analyser.fftSize = FRAME_SIZE;
      // Band-pass to the singing range: removes rumble/hum below and hiss above.
      const highpass = ctx.createBiquadFilter();
      highpass.type = "highpass";
      highpass.frequency.value = 65;
      const lowpass = ctx.createBiquadFilter();
      lowpass.type = "lowpass";
      lowpass.frequency.value = 2000;
      ctx.createMediaStreamSource(stream).connect(highpass).connect(lowpass).connect(analyser);
      const noise = new NoiseFloor();
      const tracker = new PitchTracker();
      const frame = new Float32Array(FRAME_SIZE);
      history.current = [];

      let dropouts = DROPOUT_FRAMES;
      const tick = () => {
        analyser.getFloatTimeDomainData(frame);
        const nowMs = performance.now();
        const now = nowMs / 1000;
        const level = rms(frame);
        const tuning = tuningFor(sensitivityRef.current);
        noise.margin = tuning.margin;
        noise.minGate = tuning.minGate;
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
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      releaseRef.current = () => {
        cancelAnimationFrame(raf);
        stream.getTracks().forEach((t) => t.stop());
        void ctx.close().catch(() => {});
      };
      setStatus("running");
    } catch {
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((t) => t.stop());
      if (context) void context.close().catch(() => {});
      if (run === runRef.current) {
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
      releaseRef.current?.();
      releaseRef.current = null;
    },
    [],
  );

  return { status, note, history, start, stop };
}
