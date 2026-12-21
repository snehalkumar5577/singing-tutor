import { describe, expect, it } from "vitest";
import { PitchTracker } from "./tracker";

describe("PitchTracker", () => {
  const run = (freqs: (number | null)[]) => {
    const t = new PitchTracker();
    return freqs.map((f) => t.update(f));
  };
  const cents = (a: number, b: number) => Math.abs(1200 * Math.log2(a / b));

  it("holds one octave when the detector flips between Sa and the octave below", () => {
    const flips = Array.from({ length: 40 }, (_, i) => (i % 3 === 2 ? 130.81 : 261.63));
    const out = run(flips).filter((v): v is number => v !== null);
    expect(out.length).toBeGreaterThan(30);
    for (const v of out) expect(cents(v, 261.63)).toBeLessThan(10);
  });

  it("holds one octave when the detector flips upward", () => {
    const flips = Array.from({ length: 40 }, (_, i) => (i % 4 === 3 ? 523.25 : 261.63));
    for (const v of run(flips).filter((v): v is number => v !== null)) {
      expect(cents(v, 261.63)).toBeLessThan(10);
    }
  });

  it("follows a real octave change once it persists", () => {
    const out = run([...Array(10).fill(220), ...Array(30).fill(440)]);
    expect(cents(out[out.length - 1]!, 440)).toBeLessThan(10);
  });

  it("passes ordinary note changes straight through", () => {
    const out = run([...Array(8).fill(220), ...Array(8).fill(246.94)]);
    expect(cents(out[out.length - 1]!, 246.94)).toBeLessThan(10);
  });

  it("forgets the held octave after silence", () => {
    const out = run([...Array(8).fill(220), ...Array(20).fill(null), ...Array(8).fill(440)]);
    expect(cents(out[out.length - 1]!, 440)).toBeLessThan(10);
  });
});
