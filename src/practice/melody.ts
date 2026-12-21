import { targetFromSemitone, type TargetNote } from "./exercises";
import { centsToScore, meanScore, ON_PITCH_CENTS } from "./scoring";

export interface MelodyNote {
  semitone: number;
  beats: number;
}

export interface Melody {
  id: string;
  title: string;
  bpm: number;
  notes: readonly MelodyNote[];
}

function notesFrom(semitones: readonly number[], beats: readonly number[]): MelodyNote[] {
  return semitones.map((semitone, i) => ({ semitone, beats: beats[i] }));
}

export const MELODIES: readonly Melody[] = [
  {
    id: "twinkle",
    title: "Twinkle Twinkle",
    bpm: 100,
    notes: notesFrom(
      [0, 0, 7, 7, 9, 9, 7, 5, 5, 4, 4, 2, 2, 0],
      [1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 2],
    ),
  },
  {
    id: "ode-to-joy",
    title: "Ode to Joy",
    bpm: 110,
    notes: notesFrom(
      [4, 4, 5, 7, 7, 5, 4, 2, 0, 0, 2, 4, 4, 2, 2],
      [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2],
    ),
  },
  {
    id: "sargam",
    title: "Sargam ascent",
    bpm: 90,
    notes: notesFrom(
      [0, 2, 4, 5, 7, 9, 11, 12],
      [1, 1, 1, 1, 1, 1, 1, 2],
    ),
  },
  {
    id: "bilawal-palte",
    title: "Bilawal palte",
    bpm: 84,
    notes: notesFrom(
      [0, 2, 4, 5, 7, 9, 11, 12, 11, 9, 7, 5, 4, 2, 0],
      [1, 1, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 2],
    ),
  },
  {
    id: "bhupali",
    title: "Bhupali",
    bpm: 80,
    notes: notesFrom(
      [0, 2, 4, 7, 9, 12, 9, 7, 4, 2, 0],
      [1, 1, 1, 1, 1, 2, 1, 1, 1, 1, 2],
    ),
  },
];

export function melodyDurationMs(melody: Melody): number {
  return melody.notes.reduce((total, note) => total + (note.beats * 60000) / melody.bpm, 0);
}

export function buildMelodyTargets(melody: Melody, saMidiValue: number): TargetNote[] {
  return melody.notes.map((note) => targetFromSemitone(saMidiValue, note.semitone));
}

export interface MelodySnapshot {
  index: number;
  cents: number | null;
  onPitch: boolean;
  scores: (number | null)[];
  deviations: (number | null)[];
  accuracy: number | null;
  progress: number;
  done: boolean;
}

export interface MelodySessionOptions {
  onPitchCents?: number;
}

export class MelodySession {
  private readonly targets: TargetNote[];
  private readonly endTimesMs: number[];
  private readonly totalMs: number;
  private readonly onPitchCents: number;
  private started = false;
  private startTime = 0;
  private centsSums: number[] = [];
  private signedCentsSums: number[] = [];
  private sampleCounts: number[] = [];
  private index = -1;
  private cents: number | null = null;
  private onPitch = false;
  private progress = 0;
  private done = false;

  constructor(melody: Melody, saMidiValue: number, options: MelodySessionOptions = {}) {
    this.targets = buildMelodyTargets(melody, saMidiValue);
    this.onPitchCents = options.onPitchCents ?? ON_PITCH_CENTS;
    this.endTimesMs = [];
    let elapsed = 0;
    for (const note of melody.notes) {
      elapsed += (note.beats * 60000) / melody.bpm;
      this.endTimesMs.push(elapsed);
    }
    this.totalMs = elapsed;
    this.clearSamples();
  }

  start(startTimeMs: number): void {
    this.started = true;
    this.startTime = startTimeMs;
    this.clearSamples();
    this.index = -1;
    this.cents = null;
    this.onPitch = false;
    this.progress = 0;
    this.done = false;
  }

  update(midi: number | null, timeMs: number): MelodySnapshot {
    if (!this.started) {
      this.index = -1;
      this.cents = null;
      this.onPitch = false;
      this.progress = 0;
      this.done = false;
      return this.snapshot;
    }

    const elapsed = timeMs - this.startTime;
    if (elapsed < 0) {
      this.index = -1;
      this.cents = null;
      this.onPitch = false;
      this.progress = 0;
      this.done = false;
      return this.snapshot;
    }

    if (elapsed >= this.totalMs) {
      this.done = true;
      this.index = this.targets.length;
      this.cents = null;
      this.onPitch = false;
      this.progress = 1;
      return this.snapshot;
    }

    let active = 0;
    while (active < this.endTimesMs.length - 1 && elapsed >= this.endTimesMs[active]) {
      active += 1;
    }
    this.index = active;
    this.progress = Math.min(1, Math.max(0, elapsed / this.totalMs));
    this.done = false;

    if (midi === null) {
      this.cents = null;
      this.onPitch = false;
    } else {
      const cents = (midi - this.targets[active].midi) * 100;
      this.cents = cents;
      this.onPitch = Math.abs(cents) <= this.onPitchCents;
      this.centsSums[active] += Math.abs(cents);
      this.signedCentsSums[active] += cents;
      this.sampleCounts[active] += 1;
    }

    return this.snapshot;
  }

  get snapshot(): MelodySnapshot {
    const scores = this.centsSums.map((sum, i) =>
      this.sampleCounts[i] > 0 ? centsToScore(sum / this.sampleCounts[i]) : null,
    );
    const deviations = this.signedCentsSums.map((sum, i) =>
      this.sampleCounts[i] > 0 ? sum / this.sampleCounts[i] : null,
    );
    const anySung = this.sampleCounts.some((count) => count > 0);
    return {
      index: this.index,
      cents: this.cents,
      onPitch: this.onPitch,
      scores,
      deviations,
      accuracy: anySung ? meanScore(scores.map((score) => score ?? 0)) : null,
      progress: this.progress,
      done: this.done,
    };
  }

  reset(): void {
    this.started = false;
    this.startTime = 0;
    this.clearSamples();
    this.index = -1;
    this.cents = null;
    this.onPitch = false;
    this.progress = 0;
    this.done = false;
  }

  private clearSamples(): void {
    this.centsSums = this.targets.map(() => 0);
    this.signedCentsSums = this.targets.map(() => 0);
    this.sampleCounts = this.targets.map(() => 0);
  }
}
