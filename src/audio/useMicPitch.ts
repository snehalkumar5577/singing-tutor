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

export const HISTORY_SECONDS = 6;
const FRAME_SIZE = 4096;
// Frames without a pitch tolerated before showing "listening…", to avoid flicker.
const DROPOUT_FRAMES = 6;

/**
 * Reads the microphone and reports the detected note each animation frame.
 * Pitch detection stays in ../pitch; this hook only wires audio to React.
 */
export function useMicPitch(saPitchClass: number, sensitivity: Sensitivity) {
  const [status, setStatus] = useState<MicStatus>("idle");
  const [note, setNote] = useState<NoteInfo | null>(null);
  const history = useRef<HistoryPoint[]>([]);
  const saRef = useRef(saPitchClass);
  saRef.current = saPitchClass;
  const sensitivityRef = useRef(sensitivity);
  sensitivityRef.current = sensitivity;
  const stopRef = useRef<() => void>(() => {});

  const stop = useCallback(() => {
    stopRef.current();
    stopRef.current = () => {};
    setNote(null);
    setStatus("idle");
  }, []);

  const start = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatus("denied");
      return;
    }
    setStatus("requesting");
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true },
      });
    } catch {
      setStatus("denied");
      return;
    }

    const context = new AudioContext();
    // iOS Safari can start the context suspended even after a tap.
    await context.resume().catch(() => {});
    const analyser = context.createAnalyser();
    analyser.fftSize = FRAME_SIZE;
    // Band-pass to the singing range: removes rumble/hum below and hiss above.
    const highpass = context.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 65;
    const lowpass = context.createBiquadFilter();
    lowpass.type = "lowpass";
    lowpass.frequency.value = 2000;
    context.createMediaStreamSource(stream).connect(highpass).connect(lowpass).connect(analyser);
    const noise = new NoiseFloor();
    const tracker = new PitchTracker();
    const frame = new Float32Array(FRAME_SIZE);
    history.current = [];

    let raf = 0;
    let dropouts = DROPOUT_FRAMES;
    const tick = () => {
      analyser.getFloatTimeDomainData(frame);
      const now = performance.now() / 1000;
      const level = rms(frame);
      const tuning = tuningFor(sensitivityRef.current);
      noise.margin = tuning.margin;
      noise.minGate = tuning.minGate;
      const detected =
        level >= noise.gate
          ? detectPitch(frame, context.sampleRate, { silenceRms: 0, threshold: tuning.yinThreshold })
          : null;
      noise.update(level, detected !== null);
      const frequency = tracker.update(detected ? detected.frequency : null);
      if (frequency !== null) {
        dropouts = 0;
        const info = describeFrequency(frequency, saRef.current);
        history.current.push({ time: now, midi: info.midi });
        setNote(info);
      } else {
        dropouts++;
        history.current.push({ time: now, midi: null });
        if (dropouts >= DROPOUT_FRAMES) setNote(null);
      }
      const cutoff = now - HISTORY_SECONDS;
      while (history.current.length && history.current[0].time < cutoff) history.current.shift();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);

    stopRef.current = () => {
      cancelAnimationFrame(raf);
      stream.getTracks().forEach((t) => t.stop());
      void context.close();
    };
    setStatus("running");
  }, []);

  useEffect(() => () => stopRef.current(), []);

  return { status, note, history, start, stop };
}
