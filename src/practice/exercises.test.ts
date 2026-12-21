import { describe, expect, it } from "vitest";
import {
  ALL_SWARAS,
  buildNoteExercise,
  buildScaleExercise,
  ExerciseSession,
  saMidi,
  SCALES,
  SHUDDHA_SWARAS,
  targetFromSemitone,
  type TargetNote,
} from "./exercises";

describe("exercise definitions", () => {
  it("exposes the shuddha swaras and both scales", () => {
    expect(SHUDDHA_SWARAS).toEqual([0, 2, 4, 5, 7, 9, 11]);
    expect(ALL_SWARAS).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(SCALES.map((scale) => scale.id)).toEqual(["major", "komal"]);
    expect(SCALES[0].intervals).toEqual([0, 2, 4, 5, 7, 9, 11, 12]);
    expect(SCALES[1].intervals).toEqual([0, 2, 3, 5, 7, 8, 10, 12]);
  });

  it("computes Sa MIDI with C4 = 60", () => {
    expect(saMidi(0, 4)).toBe(60);
    expect(saMidi(2, 4)).toBe(62);
    expect(saMidi(0, 5)).toBe(72);
    expect(saMidi(11, 3)).toBe(59);
  });

  it("builds target notes and exercises from Sa", () => {
    expect(targetFromSemitone(60, 7)).toEqual({ midi: 67, semitone: 7 });
    expect(buildNoteExercise(60, 4)).toEqual([{ midi: 64, semitone: 4 }]);
    expect(buildScaleExercise(60, SCALES[0])).toEqual([
      { midi: 60, semitone: 0 },
      { midi: 62, semitone: 2 },
      { midi: 64, semitone: 4 },
      { midi: 65, semitone: 5 },
      { midi: 67, semitone: 7 },
      { midi: 69, semitone: 9 },
      { midi: 71, semitone: 11 },
      { midi: 72, semitone: 12 },
    ]);
    expect(buildScaleExercise(62, SCALES[1]).map((t) => t.midi)).toEqual([
      62, 64, 65, 67, 69, 70, 72, 74,
    ]);
  });
});

describe("ExerciseSession", () => {
  const C4: TargetNote = { midi: 60, semitone: 0 };
  const D4: TargetNote = { midi: 62, semitone: 2 };

  it("is complete immediately with no targets", () => {
    const session = new ExerciseSession([]);
    const snapshot = session.update(60, 0);
    expect(snapshot.status).toBe("complete");
    expect(snapshot.currentIndex).toBe(0);
    expect(snapshot.cents).toBeNull();
    expect(snapshot.onPitch).toBe(false);
    expect(snapshot.holdProgress).toBe(0);
    expect(snapshot.scores).toEqual([]);
    expect(snapshot.deviations).toEqual([]);
    expect(snapshot.accuracy).toBeNull();
  });

  it("completes a held note after holdMs and reports progress", () => {
    const session = new ExerciseSession([C4]);
    expect(session.snapshot.status).toBe("active");

    const first = session.update(60, 1000);
    expect(first.cents).toBe(0);
    expect(first.onPitch).toBe(true);
    expect(first.holdProgress).toBe(0);
    expect(first.currentIndex).toBe(0);

    const half = session.update(60, 1200);
    expect(half.holdProgress).toBe(0.5);
    expect(half.currentIndex).toBe(0);
    expect(half.scores).toEqual([]);

    const done = session.update(60, 1400);
    expect(done.currentIndex).toBe(1);
    expect(done.status).toBe("complete");
    expect(done.cents).toBeNull();
    expect(done.onPitch).toBe(false);
    expect(done.holdProgress).toBe(0);
    expect(done.scores).toEqual([100]);
    expect(done.deviations).toEqual([0]);
    expect(done.accuracy).toBe(100);
  });

  it("honours custom holdMs and scores the mean deviation during the hold", () => {
    const session = new ExerciseSession([C4], { holdMs: 100 });
    // +10 cents then -10 cents: mean absolute deviation is 10 cents.
    session.update(60.1, 0);
    const done = session.update(59.9, 100);
    expect(done.scores).toEqual([80]);
    expect(done.accuracy).toBe(80);
    // Signed deviations cancel out even though the absolute mean is 10 cents.
    expect(done.deviations).toEqual([0]);
  });

  it("reports raw cents and resets the hold on an out-of-tune note", () => {
    const session = new ExerciseSession([C4]);
    session.update(60, 0);
    expect(session.update(60, 200).holdProgress).toBe(0.5);

    const off = session.update(60.5, 250);
    expect(off.cents).toBeCloseTo(50, 10);
    expect(off.onPitch).toBe(false);
    expect(off.holdProgress).toBe(0);
    expect(off.currentIndex).toBe(0);

    // A fresh hold needs the full holdMs again.
    const restart = session.update(60, 300);
    expect(restart.holdProgress).toBe(0);
    expect(session.update(60, 600).holdProgress).toBe(0.75);
    const done = session.update(60, 700);
    expect(done.status).toBe("complete");
    expect(done.scores).toEqual([100]);
  });

  it("resets the hold on silence", () => {
    const session = new ExerciseSession([C4]);
    session.update(60, 0);
    session.update(60, 300);

    const silent = session.update(null, 350);
    expect(silent.cents).toBeNull();
    expect(silent.onPitch).toBe(false);
    expect(silent.holdProgress).toBe(0);

    session.update(60, 400);
    expect(session.snapshot.holdProgress).toBe(0);
    expect(session.update(60, 800).status).toBe("complete");
  });

  it("treats the on-pitch boundary as inclusive", () => {
    const session = new ExerciseSession([C4], { holdMs: 10, onPitchCents: 25 });
    const atBoundary = session.update(60.25, 0);
    expect(atBoundary.cents).toBe(25);
    expect(atBoundary.onPitch).toBe(true);
    expect(session.update(60.25, 10).status).toBe("complete");

    const second = new ExerciseSession([C4], { holdMs: 10, onPitchCents: 25 });
    const justOutside = second.update(60.26, 0);
    expect(justOutside.cents).toBeCloseTo(26, 10);
    expect(justOutside.onPitch).toBe(false);
    expect(second.update(60.26, 10).status).toBe("active");
  });

  it("progresses through multiple notes and averages their scores", () => {
    const session = new ExerciseSession([C4, D4], { holdMs: 100 });

    session.update(60, 0);
    const afterFirst = session.update(60, 100);
    expect(afterFirst.currentIndex).toBe(1);
    expect(afterFirst.status).toBe("active");
    expect(afterFirst.cents).toBeNull();
    expect(afterFirst.onPitch).toBe(false);
    expect(afterFirst.holdProgress).toBe(0);
    expect(afterFirst.scores).toEqual([100]);
    expect(afterFirst.deviations).toEqual([0, null]);
    expect(afterFirst.accuracy).toBe(100);

    // Second target is D4 (62); 10 cents sharp scores 80.
    session.update(62.1, 200);
    const afterSecond = session.update(62.1, 300);
    expect(afterSecond.status).toBe("complete");
    expect(afterSecond.currentIndex).toBe(2);
    expect(afterSecond.scores).toEqual([100, 80]);
    expect(afterSecond.deviations[0]).toBe(0);
    expect(afterSecond.deviations[1]).toBeCloseTo(10, 6);
    expect(afterSecond.accuracy).toBe(90);
  });

  it("returns fresh snapshot objects and arrays", () => {
    const targets = [{ ...C4 }];
    const session = new ExerciseSession(targets);
    targets[0].midi = 72;

    session.update(60, 0);
    session.update(60, 400);
    const snap = session.snapshot;
    expect(snap.targets[0].midi).toBe(60);
    expect(snap.scores).toEqual([100]);
    expect(snap.deviations).toEqual([0]);

    (snap.targets[0] as TargetNote).midi = 99;
    snap.scores.push(0);
    snap.deviations.push(99);
    const again = session.snapshot;
    expect(again.targets[0].midi).toBe(60);
    expect(again.scores).toEqual([100]);
    expect(again.deviations).toEqual([0]);
  });

  it("resets back to the first target", () => {
    const session = new ExerciseSession([C4, D4], { holdMs: 100 });
    session.update(60, 0);
    session.update(60, 100);
    session.update(62.1, 200);
    session.update(62.1, 300);
    expect(session.snapshot.status).toBe("complete");

    session.reset();
    const reset = session.snapshot;
    expect(reset.currentIndex).toBe(0);
    expect(reset.status).toBe("active");
    expect(reset.scores).toEqual([]);
    expect(reset.deviations).toEqual([null, null]);
    expect(reset.accuracy).toBeNull();
    expect(reset.cents).toBeNull();
    expect(reset.onPitch).toBe(false);
    expect(reset.holdProgress).toBe(0);

    session.update(60, 0);
    expect(session.snapshot.holdProgress).toBe(0);
    session.update(60, 100);
    expect(session.snapshot.currentIndex).toBe(1);
  });

  it("records signed deviations as sharp or flat and resets them", () => {
    const session = new ExerciseSession([C4, D4], { holdMs: 100, onPitchCents: 25 });

    // C4 held 20 cents sharp.
    session.update(60.2, 0);
    const first = session.update(60.2, 100);
    expect(first.scores).toEqual([60]);
    expect(first.deviations[1]).toBeNull();
    expect(first.deviations[0]).toBeCloseTo(20, 6);

    // D4 held 20 cents flat.
    session.update(61.8, 200);
    const second = session.update(61.8, 300);
    expect(second.status).toBe("complete");
    expect(second.deviations[0]).toBeCloseTo(20, 6);
    expect(second.deviations[1]).toBeCloseTo(-20, 6);
    expect(second.deviations[0]).toBeGreaterThan(0);
    expect(second.deviations[1]).toBeLessThan(0);

    session.reset();
    expect(session.snapshot.deviations).toEqual([null, null]);

    session.update(60.2, 400);
    const afterReset = session.update(60.2, 500);
    expect(afterReset.deviations[1]).toBeNull();
    expect(afterReset.deviations[0]).toBeCloseTo(20, 6);
  });
});
