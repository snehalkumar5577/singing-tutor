import { describe, expect, it } from "vitest";
import {
  describeFrequency,
  frequencyToMidi,
  midiToFrequency,
  sargamDevanagari,
  sargamOctaveMark,
  sargamWithOctave,
} from "./notes";

describe("sargamOctaveMark", () => {
  it("marks octaves above the middle register", () => {
    expect(sargamOctaveMark(0)).toBe("");
    expect(sargamOctaveMark(11)).toBe("");
    expect(sargamOctaveMark(12)).toBe("′");
    expect(sargamOctaveMark(24)).toBe("″");
    expect(sargamOctaveMark(25)).toBe("″");
  });

  it("leaves negative semitones unmarked", () => {
    expect(sargamOctaveMark(-1)).toBe("");
    expect(sargamOctaveMark(-12)).toBe("");
  });
});

describe("sargamWithOctave", () => {
  it("combines the sargam name with its octave mark", () => {
    expect(sargamWithOctave(0)).toBe("Sa");
    expect(sargamWithOctave(11)).toBe("Ni");
    expect(sargamWithOctave(12)).toBe("Sa′");
    expect(sargamWithOctave(24)).toBe("Sa″");
    expect(sargamWithOctave(25)).toBe("Re♭″");
    expect(sargamWithOctave(-1)).toBe("Ni");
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

describe("sargamDevanagari", () => {
  it("marks komal and tivra swaras", () => {
    expect(sargamDevanagari(0)).toEqual({ letter: "सा", variant: null });
    expect(sargamDevanagari(1)).toEqual({ letter: "रे", variant: "komal" });
    expect(sargamDevanagari(6)).toEqual({ letter: "म", variant: "tivra" });
    expect(sargamDevanagari(12)).toEqual({ letter: "सा", variant: null });
  });
});

describe("midiToFrequency", () => {
  it("maps A4 to 440 Hz", () => {
    expect(midiToFrequency(69)).toBe(440);
    expect(midiToFrequency(81)).toBe(880);
  });

  it("round-trips through frequencyToMidi", () => {
    for (const midi of [36, 60, 69, 72, 84, 96]) {
      expect(frequencyToMidi(midiToFrequency(midi))).toBeCloseTo(midi, 10);
    }
  });
});
