import { frequencyToMidi } from "./notes";

const ONSET_FRAMES = 4;
/** Null frames tolerated inside one note before the tracker forgets it (~200 ms). */
const MAX_GAP = 12;
/** Frames an octave jump must persist before it is believed. */
const OCTAVE_CONFIRM_FRAMES = 10;
/** How close (semitones) a jump must be to a whole octave to count as an octave error. */
const OCTAVE_TOLERANCE = 1.5;

const midiToFrequency = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

function octaveOffset(delta: number): number {
  const k = Math.round(delta / 12);
  return k !== 0 && Math.abs(delta - 12 * k) < OCTAVE_TOLERANCE ? k : 0;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/**
 * Stabilises raw per-frame pitch against octave errors: a detector reading
 * that is a whole octave away from the note being held is folded back to it,
 * unless it persists, in which case the singer really did change octave.
 */
export class PitchTracker {
  private stable: number | null = null;
  private gap = 0;
  private onset: number[] = [];
  private jumpDirection = 0;
  private jumpFrames = 0;

  update(frequency: number | null): number | null {
    if (frequency === null) {
      if (++this.gap > MAX_GAP) this.reset();
      return null;
    }
    this.gap = 0;
    const midi = frequencyToMidi(frequency);

    if (this.stable === null) return this.collectOnset(midi);

    const k = octaveOffset(midi - this.stable);
    if (k === 0) {
      this.jumpFrames = 0;
      this.stable = midi;
      return frequency;
    }

    const direction = Math.sign(k);
    this.jumpFrames = direction === this.jumpDirection ? this.jumpFrames + 1 : 1;
    this.jumpDirection = direction;
    if (this.jumpFrames >= OCTAVE_CONFIRM_FRAMES) {
      this.stable = midi;
      this.jumpFrames = 0;
      return frequency;
    }
    const folded = midi - 12 * k;
    this.stable = folded;
    return midiToFrequency(folded);
  }

  /** The first frames of a note are voted on, since there is nothing to compare against yet. */
  private collectOnset(midi: number): number | null {
    this.onset.push(midi);
    if (this.onset.length < ONSET_FRAMES) return null;

    const first = this.onset[0];
    const groups = new Map<number, number[]>();
    for (const m of this.onset) {
      const k = octaveOffset(m - first);
      groups.set(k, [...(groups.get(k) ?? []), m]);
    }
    // Largest group wins; a tie goes to the octave nearest the first reading.
    const [winner] = [...groups.entries()].sort(
      (a, b) => b[1].length - a[1].length || Math.abs(a[0]) - Math.abs(b[0]),
    );
    this.stable = median(winner[1]);
    this.onset = [];
    return midiToFrequency(this.stable);
  }

  private reset() {
    this.stable = null;
    this.onset = [];
    this.jumpFrames = 0;
    this.jumpDirection = 0;
  }
}
