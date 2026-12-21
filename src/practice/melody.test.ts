import { describe, expect, it } from "vitest";
import {
  buildMelodyTargets,
  MELODIES,
  melodyDurationMs,
  MelodySession,
  type Melody,
} from "./melody";

const SIMPLE: Melody = {
  id: "simple",
  title: "Simple",
  bpm: 120,
  notes: [
    { semitone: 0, beats: 1 },
    { semitone: 2, beats: 2 },
  ],
};

describe("melodies", () => {
  it("bundles the five melodies", () => {
    expect(MELODIES.map((m) => m.id)).toEqual([
      "twinkle",
      "ode-to-joy",
      "sargam",
      "bilawal-palte",
      "bhupali",
    ]);
    for (const melody of MELODIES) {
      expect(melody.notes.length).toBeGreaterThan(0);
      for (const note of melody.notes) {
        expect(Number.isFinite(note.semitone)).toBe(true);
        expect(note.beats).toBeGreaterThan(0);
      }
    }
  });

  it("computes duration from beats and bpm", () => {
    expect(melodyDurationMs(SIMPLE)).toBe(1500);
    const twinkle = MELODIES.find((m) => m.id === "twinkle")!;
    // 16 beats at 100 bpm = 9.6 s.
    expect(melodyDurationMs(twinkle)).toBeCloseTo(9600, 6);
  });

  it("builds targets relative to Sa", () => {
    expect(buildMelodyTargets(SIMPLE, 60)).toEqual([
      { midi: 60, semitone: 0 },
      { midi: 62, semitone: 2 },
    ]);
    expect(buildMelodyTargets(SIMPLE, 62).map((t) => t.midi)).toEqual([62, 64]);
  });
});

describe("MelodySession", () => {
  it("reports an idle snapshot before start", () => {
    const session = new MelodySession(SIMPLE, 60);
    const snap = session.update(60, 500);
    expect(snap).toEqual({
      index: -1,
      cents: null,
      onPitch: false,
      scores: [null, null],
      deviations: [null, null],
      accuracy: null,
      progress: 0,
      done: false,
    });
  });

  it("handles lead-in time before startTimeMs", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(1000);
    const snap = session.update(60, 900);
    expect(snap.index).toBe(-1);
    expect(snap.cents).toBeNull();
    expect(snap.onPitch).toBe(false);
    expect(snap.scores).toEqual([null, null]);
    expect(snap.deviations).toEqual([null, null]);
    expect(snap.accuracy).toBeNull();
    expect(snap.progress).toBe(0);
    expect(snap.done).toBe(false);
  });

  it("tracks the active note window over time", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(1000);

    const start = session.update(60, 1000);
    expect(start.index).toBe(0);
    expect(start.cents).toBe(0);
    expect(start.onPitch).toBe(true);
    expect(start.progress).toBe(0);
    expect(start.done).toBe(false);

    const nearEnd = session.update(60, 1499);
    expect(nearEnd.index).toBe(0);
    expect(nearEnd.progress).toBeCloseTo(499 / 1500, 6);

    const secondNote = session.update(62, 1500);
    expect(secondNote.index).toBe(1);
    expect(secondNote.cents).toBe(0);
    expect(secondNote.progress).toBeCloseTo(500 / 1500, 6);
    expect(secondNote.done).toBe(false);

    const stillSecond = session.update(62, 2499);
    expect(stillSecond.index).toBe(1);
    expect(stillSecond.done).toBe(false);
  });

  it("scores each note from the mean absolute cents and averages them", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(0);

    // Note 0 (Sa): +10 cents => 80.
    session.update(60.1, 100);
    // Note 1 (Re): 0 cents and +25 cents => mean abs 12.5 => 75.
    const s1 = session.update(62, 600);
    expect(s1.scores).toEqual([80, 100]);
    expect(s1.deviations[0]).toBeCloseTo(10, 6);
    expect(s1.deviations[1]).toBe(0);
    expect(s1.accuracy).toBe(90);

    const s2 = session.update(62.25, 700);
    expect(s2.scores).toEqual([80, 75]);
    expect(s2.deviations[0]).toBeCloseTo(10, 6);
    expect(s2.deviations[1]).toBeCloseTo(12.5, 6);
    expect(s2.accuracy).toBe(77.5);
  });

  it("does not count silence samples towards a note score", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(0);

    const silent = session.update(null, 100);
    expect(silent.index).toBe(0);
    expect(silent.cents).toBeNull();
    expect(silent.onPitch).toBe(false);
    expect(silent.scores).toEqual([null, null]);
    expect(silent.deviations).toEqual([null, null]);
    expect(silent.accuracy).toBeNull();

    const sung = session.update(60.25, 200);
    // Only the sung sample counts: 25 cents => 50. The unsung note counts as 0.
    expect(sung.scores).toEqual([50, null]);
    expect(sung.deviations).toEqual([25, null]);
    expect(sung.accuracy).toBe(25);

    const silentSecond = session.update(null, 600);
    expect(silentSecond.index).toBe(1);
    expect(silentSecond.cents).toBeNull();
    expect(silentSecond.onPitch).toBe(false);
    expect(silentSecond.scores).toEqual([50, null]);
    expect(silentSecond.deviations).toEqual([25, null]);
    expect(silentSecond.accuracy).toBe(25);
  });

  it("counts skipped notes as zero when the melody ends", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(0);

    // Note 0 (Sa) exactly in tune => 100.
    session.update(60, 100);
    // Skip note 1 entirely (silence) and run to completion.
    const done = session.update(null, 1500);
    expect(done.done).toBe(true);
    expect(done.scores).toEqual([100, null]);
    expect(done.accuracy).toBe(50);
  });

  it("uses the configured on-pitch tolerance", () => {
    // 0.125 is exact in binary, so 60.125 lands exactly on the 12.5-cent boundary.
    const session = new MelodySession(SIMPLE, 60, { onPitchCents: 12.5 });
    session.start(0);

    const boundary = session.update(60.125, 100);
    expect(boundary.cents).toBe(12.5);
    expect(boundary.onPitch).toBe(true);

    const outside = session.update(60.13, 200);
    expect(outside.cents).toBeGreaterThan(12.5);
    expect(outside.onPitch).toBe(false);
  });

  it("enters the done state at the total duration", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(1000);
    session.update(60, 1000);
    session.update(62, 2000);

    const done = session.update(null, 2500);
    expect(done.done).toBe(true);
    expect(done.index).toBe(2);
    expect(done.cents).toBeNull();
    expect(done.onPitch).toBe(false);
    expect(done.progress).toBe(1);
    expect(done.scores).toEqual([100, 100]);
    expect(done.deviations).toEqual([0, 0]);
    expect(done.accuracy).toBe(100);

    const beyond = session.update(60, 3000);
    expect(beyond.done).toBe(true);
    expect(beyond.index).toBe(2);
    expect(beyond.cents).toBeNull();
    expect(beyond.onPitch).toBe(false);
    expect(beyond.progress).toBe(1);
  });

  it("resets to the pre-start state", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(0);
    session.update(60, 100);
    session.update(62, 600);
    session.update(null, 1500);
    expect(session.snapshot.done).toBe(true);
    expect(session.snapshot.scores).toEqual([100, 100]);

    session.reset();
    expect(session.snapshot).toEqual({
      index: -1,
      cents: null,
      onPitch: false,
      scores: [null, null],
      deviations: [null, null],
      accuracy: null,
      progress: 0,
      done: false,
    });
    expect(session.update(60, 100).index).toBe(-1);
  });

  it("returns fresh snapshot arrays", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(0);
    session.update(60, 100);
    const snap = session.snapshot;
    snap.scores[0] = 0;
    snap.scores.push(0);
    snap.deviations[0] = 99;
    snap.deviations.push(99);
    expect(session.snapshot.scores).toEqual([100, null]);
    expect(session.snapshot.deviations).toEqual([0, null]);
  });

  it("reports signed deviations as sharp or flat and clears them on reset", () => {
    const session = new MelodySession(SIMPLE, 60);
    session.start(0);

    // Note 0 (Sa) sung 20 cents sharp; note 1 (Re) left unsung.
    const sharp = session.update(60.2, 100);
    expect(sharp.deviations[1]).toBeNull();
    expect(sharp.deviations[0]).toBeCloseTo(20, 6);
    expect(sharp.deviations[0]).toBeGreaterThan(0);

    const after = session.update(null, 600);
    expect(after.index).toBe(1);
    expect(after.deviations[0]).toBeCloseTo(20, 6);
    expect(after.deviations[1]).toBeNull();

    // Restart and sing note 0 20 cents flat.
    session.start(2000);
    expect(session.snapshot.deviations).toEqual([null, null]);
    const flat = session.update(59.8, 2100);
    expect(flat.deviations[1]).toBeNull();
    expect(flat.deviations[0]).toBeCloseTo(-20, 6);
    expect(flat.deviations[0]).toBeLessThan(0);

    session.reset();
    expect(session.snapshot.deviations).toEqual([null, null]);
  });
});
