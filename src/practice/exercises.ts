import { centsToScore, meanScore, ON_PITCH_CENTS } from "./scoring";

export interface TargetNote {
  midi: number;
  semitone: number;
}

export interface ScaleDefinition {
  id: string;
  name: string;
  intervals: readonly number[];
}

export const SCALES: readonly ScaleDefinition[] = [
  { id: "major", name: "Shuddha scale (Bilawal)", intervals: [0, 2, 4, 5, 7, 9, 11, 12] },
  { id: "komal", name: "Komal scale (Asavari)", intervals: [0, 2, 3, 5, 7, 8, 10, 12] },
];

export const SHUDDHA_SWARAS: readonly number[] = [0, 2, 4, 5, 7, 9, 11];

export const ALL_SWARAS: readonly number[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

export function saMidi(saPitchClass: number, saOctave: number): number {
  return 12 * (saOctave + 1) + saPitchClass;
}

export function targetFromSemitone(saMidiValue: number, semitone: number): TargetNote {
  return { midi: saMidiValue + semitone, semitone };
}

export function buildNoteExercise(saMidiValue: number, semitone: number): TargetNote[] {
  return [targetFromSemitone(saMidiValue, semitone)];
}

export function buildScaleExercise(
  saMidiValue: number,
  scale: ScaleDefinition,
): TargetNote[] {
  return scale.intervals.map((semitone) => targetFromSemitone(saMidiValue, semitone));
}

export type ExerciseStatus = "active" | "complete";

export interface ExerciseSnapshot {
  targets: readonly TargetNote[];
  currentIndex: number;
  cents: number | null;
  onPitch: boolean;
  holdProgress: number;
  scores: number[];
  deviations: (number | null)[];
  accuracy: number | null;
  status: ExerciseStatus;
}

export interface ExerciseOptions {
  holdMs?: number;
  onPitchCents?: number;
}

function copyTargets(targets: readonly TargetNote[]): TargetNote[] {
  return targets.map((target) => ({ ...target }));
}

export class ExerciseSession {
  private readonly targets: TargetNote[];
  private readonly holdMs: number;
  private readonly onPitchCents: number;
  private currentIndex = 0;
  private cents: number | null = null;
  private onPitch = false;
  private holdProgress = 0;
  private holdStart: number | null = null;
  private holdCentsSum = 0;
  private holdSignedCentsSum = 0;
  private holdSampleCount = 0;
  private scores: number[] = [];
  private deviations: (number | null)[];
  private status: ExerciseStatus;

  constructor(targets: readonly TargetNote[], options: ExerciseOptions = {}) {
    this.targets = copyTargets(targets);
    this.holdMs = options.holdMs ?? 400;
    this.onPitchCents = options.onPitchCents ?? ON_PITCH_CENTS;
    this.status = this.targets.length === 0 ? "complete" : "active";
    this.deviations = this.targets.map(() => null);
  }

  update(midi: number | null, timeMs: number): ExerciseSnapshot {
    if (this.status === "complete") {
      this.clearHold();
      this.cents = null;
      this.onPitch = false;
      this.holdProgress = 0;
      return this.snapshot;
    }

    if (midi === null) {
      this.clearHold();
      this.cents = null;
      this.onPitch = false;
      this.holdProgress = 0;
      return this.snapshot;
    }

    const target = this.targets[this.currentIndex];
    const cents = (midi - target.midi) * 100;
    const onPitch = Math.abs(cents) <= this.onPitchCents;
    this.cents = cents;
    this.onPitch = onPitch;

    if (!onPitch) {
      this.clearHold();
      this.holdProgress = 0;
      return this.snapshot;
    }

    if (this.holdStart === null || timeMs < this.holdStart) {
      this.holdStart = timeMs;
      this.holdCentsSum = 0;
      this.holdSignedCentsSum = 0;
      this.holdSampleCount = 0;
    }
    this.holdCentsSum += Math.abs(cents);
    this.holdSignedCentsSum += cents;
    this.holdSampleCount += 1;
    const heldMs = timeMs - this.holdStart;
    this.holdProgress = this.holdMs > 0 ? Math.min(1, heldMs / this.holdMs) : 1;

    if (heldMs >= this.holdMs) {
      const meanAbsCents = this.holdCentsSum / this.holdSampleCount;
      this.scores.push(centsToScore(meanAbsCents));
      this.deviations[this.currentIndex] = this.holdSignedCentsSum / this.holdSampleCount;
      this.currentIndex += 1;
      this.clearHold();
      if (this.currentIndex >= this.targets.length) {
        this.status = "complete";
      }
      this.cents = null;
      this.onPitch = false;
      this.holdProgress = 0;
      return this.snapshot;
    }

    return this.snapshot;
  }

  get snapshot(): ExerciseSnapshot {
    return {
      targets: copyTargets(this.targets),
      currentIndex: this.currentIndex,
      cents: this.cents,
      onPitch: this.onPitch,
      holdProgress: this.holdProgress,
      scores: [...this.scores],
      deviations: [...this.deviations],
      accuracy: meanScore(this.scores),
      status: this.status,
    };
  }

  reset(): void {
    this.currentIndex = 0;
    this.scores = [];
    this.deviations = this.targets.map(() => null);
    this.status = this.targets.length === 0 ? "complete" : "active";
    this.clearHold();
    this.cents = null;
    this.onPitch = false;
    this.holdProgress = 0;
  }

  private clearHold(): void {
    this.holdStart = null;
    this.holdCentsSum = 0;
    this.holdSignedCentsSum = 0;
    this.holdSampleCount = 0;
  }
}
