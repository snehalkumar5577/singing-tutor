import { midiToFrequency } from "../pitch/notes";

export { midiToFrequency };

export interface ToneNote {
  midi: number;
  durationMs: number;
}

interface ActiveVoice {
  osc: OscillatorNode;
  gain: GainNode;
}

const ATTACK_SECONDS = 0.02;
const RELEASE_SECONDS = 0.08;
const PEAK_GAIN = 0.18;
const DEFAULT_GAP_MS = 40;
const DEFAULT_NOTE_MS = 600;
const TICK_MS = 90;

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

export class ReferencePlayer {
  private ctx: AudioContext | null = null;
  private active = new Set<ActiveVoice>();

  playNote(midi: number, durationMs = DEFAULT_NOTE_MS): void {
    this.stop();
    const ctx = this.ensureContext();
    this.scheduleVoice(ctx, midi, ctx.currentTime, durationMs);
  }

  playTick(accent = false): void {
    const ctx = this.ensureContext();
    this.scheduleVoice(ctx, accent ? 81 : 76, ctx.currentTime, TICK_MS);
  }

  playSequence(notes: readonly ToneNote[], options: { gapMs?: number } = {}): number {
    this.stop();
    if (notes.length === 0) return 0;
    const gapMs = options.gapMs ?? DEFAULT_GAP_MS;
    const ctx = this.ensureContext();
    let cursor = ctx.currentTime;
    let totalMs = 0;
    for (const note of notes) {
      const durationMs = Math.max(0, note.durationMs);
      this.scheduleVoice(ctx, note.midi, cursor, durationMs);
      const durationSeconds = durationMs / 1000;
      cursor += durationSeconds + gapMs / 1000;
      totalMs += durationMs;
    }
    return totalMs + gapMs * (notes.length - 1);
  }

  stop(): void {
    for (const voice of this.active) {
      try {
        voice.osc.onended = null;
        voice.osc.stop();
      } catch {
        // A voice that already ended or was never started is safe to ignore.
      }
      try {
        voice.osc.disconnect();
        voice.gain.disconnect();
      } catch {
        // Already disconnected.
      }
    }
    this.active.clear();
  }

  close(): void {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) this.ctx = createAudioContext();
    // Called synchronously from the user gesture so iOS Safari unlocks audio.
    if (this.ctx.state !== "running") {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private scheduleVoice(
    ctx: AudioContext,
    midi: number,
    startTime: number,
    durationMs: number,
  ): void {
    const duration = Math.max(durationMs, 1) / 1000;
    const attack = Math.min(ATTACK_SECONDS, duration / 2);
    const release = Math.min(RELEASE_SECONDS, duration - attack);
    const holdUntil = startTime + Math.max(0, duration - release);

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(midiToFrequency(midi), startTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(PEAK_GAIN, startTime + attack);
    gain.gain.setValueAtTime(PEAK_GAIN, Math.max(startTime + attack, holdUntil));
    gain.gain.linearRampToValueAtTime(0, startTime + duration);

    osc.connect(gain).connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration);

    const voice: ActiveVoice = { osc, gain };
    this.active.add(voice);
    osc.onended = () => {
      this.active.delete(voice);
      osc.disconnect();
      gain.disconnect();
    };
  }
}
