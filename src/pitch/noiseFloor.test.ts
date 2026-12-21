import { describe, expect, it } from "vitest";
import { NoiseFloor, rms } from "./noiseFloor";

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

describe("NoiseFloor", () => {
  it("lets quiet singing through in a quiet room", () => {
    const nf = new NoiseFloor();
    for (let i = 0; i < 200; i++) nf.update(0.0008, false);
    expect(nf.gate).toBeLessThan(0.004);
    expect(rms(tone(220).map((v) => v * 0.1))).toBeGreaterThan(nf.gate);
  });

  it("raises the gate in a noisy room", () => {
    const nf = new NoiseFloor();
    for (let i = 0; i < 600; i++) nf.update(0.02, false);
    expect(nf.gate).toBeGreaterThan(0.04);
  });

  it("ignores singing frames when estimating the floor", () => {
    const nf = new NoiseFloor();
    const before = nf.gate;
    for (let i = 0; i < 100; i++) nf.update(0.3, true);
    expect(nf.gate).toBe(before);
  });
});
