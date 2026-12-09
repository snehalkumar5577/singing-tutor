import { describe, expect, it } from "vitest";
import { detectPitch } from "./yin";
import { describeFrequency } from "./notes";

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

describe("describeFrequency", () => {
  it("names A4 exactly", () => {
    const n = describeFrequency(440, 0);
    expect(n.western).toBe("A");
    expect(n.octave).toBe(4);
    expect(Math.abs(n.cents)).toBeLessThan(0.001);
  });

  it("reports sharp and flat in cents", () => {
    expect(describeFrequency(440 * 2 ** (30 / 1200), 0).cents).toBeCloseTo(30, 3);
    expect(describeFrequency(440 * 2 ** (-30 / 1200), 0).cents).toBeCloseTo(-30, 3);
  });

  it("labels sargam relative to a C Sa", () => {
    expect(describeFrequency(261.63, 0).sargam).toBe("Sa");
    expect(describeFrequency(293.66, 0).sargam).toBe("Re");
    expect(describeFrequency(392, 0).sargam).toBe("Pa");
  });

  it("moves sargam labels with Sa", () => {
    // Sa = D (pitch class 2): D is Sa, E is Re, A is Pa
    expect(describeFrequency(293.66, 2).sargam).toBe("Sa");
    expect(describeFrequency(329.63, 2).sargam).toBe("Re");
    expect(describeFrequency(440, 2).sargam).toBe("Pa");
    // C is komal Ni when Sa = D
    expect(describeFrequency(261.63, 2).sargam).toBe("Ni♭");
  });
});

import { NoiseFloor, rms } from "./noiseFloor";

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

import { tuningFor } from "./sensitivity";

describe("tuningFor", () => {
  it("lowers the gate as level sensitivity rises", () => {
    const low = tuningFor({ level: 0, tolerance: 50 });
    const high = tuningFor({ level: 100, tolerance: 50 });
    expect(high.minGate).toBeLessThan(low.minGate);
    expect(high.margin).toBeLessThan(low.margin);
  });

  it("loosens the pitch threshold as tolerance rises", () => {
    expect(tuningFor({ level: 50, tolerance: 100 }).yinThreshold).toBeGreaterThan(
      tuningFor({ level: 50, tolerance: 0 }).yinThreshold,
    );
  });

  it("clamps out-of-range values", () => {
    expect(tuningFor({ level: 500, tolerance: -5 })).toEqual(tuningFor({ level: 100, tolerance: 0 }));
  });
});

import { sargamDevanagari } from "./notes";

describe("sargamDevanagari", () => {
  it("marks komal and tivra swaras", () => {
    expect(sargamDevanagari(0)).toEqual({ letter: "सा", variant: null });
    expect(sargamDevanagari(1)).toEqual({ letter: "रे", variant: "komal" });
    expect(sargamDevanagari(6)).toEqual({ letter: "म", variant: "tivra" });
    expect(sargamDevanagari(12)).toEqual({ letter: "सा", variant: null });
  });
});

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
