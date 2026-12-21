import { describe, expect, it } from "vitest";
import { detectPitch } from "./yin";

const SAMPLE_RATE = 44100;
const FRAME = 4096;

function tone(frequency: number, harmonics: number[] = [1]): Float32Array {
  const out = new Float32Array(FRAME);
  for (let i = 0; i < FRAME; i++) {
    let v = 0;
    harmonics.forEach((amp, h) => {
      v += amp * Math.sin((2 * Math.PI * frequency * (h + 1) * i) / SAMPLE_RATE);
    });
    out[i] = 0.3 * v;
  }
  return out;
}

describe("detectPitch", () => {
  it.each([110, 196, 261.63, 440, 880])("detects a %f Hz sine", (f) => {
    const result = detectPitch(tone(f), SAMPLE_RATE);
    expect(result).not.toBeNull();
    expect(Math.abs(1200 * Math.log2(result!.frequency / f))).toBeLessThan(5);
  });

  it("finds the fundamental of a harmonic-rich voice-like tone", () => {
    const result = detectPitch(tone(196, [1, 0.8, 0.6, 0.4, 0.2]), SAMPLE_RATE);
    expect(result).not.toBeNull();
    expect(Math.abs(1200 * Math.log2(result!.frequency / 196))).toBeLessThan(5);
  });

  it("detects 70 Hz and stays accurate across reused scratch buffers", () => {
    const check = (frequency: number) => {
      const result = detectPitch(tone(frequency), SAMPLE_RATE);
      expect(result).not.toBeNull();
      expect(Math.abs(1200 * Math.log2(result!.frequency / frequency))).toBeLessThan(5);
    };
    check(70);
    check(440);
    check(70);
  });

  it("returns null for silence", () => {
    expect(detectPitch(new Float32Array(FRAME), SAMPLE_RATE)).toBeNull();
  });

  it("returns null for noise", () => {
    let seed = 1;
    const noise = new Float32Array(FRAME).map(() => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647 - 0.5) * 0.6;
    });
    expect(detectPitch(noise, SAMPLE_RATE)).toBeNull();
  });
});
