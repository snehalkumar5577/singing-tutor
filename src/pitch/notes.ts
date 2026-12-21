const WESTERN = ["C", "C♯", "D", "D♯", "E", "F", "F♯", "G", "G♯", "A", "A♯", "B"];
// Semitones above Sa. ♭ = komal, ♯ = tivra.
const SARGAM = ["Sa", "Re♭", "Re", "Ga♭", "Ga", "Ma", "Ma♯", "Pa", "Dha♭", "Dha", "Ni♭", "Ni"];

// Devanagari base letter for each semitone above Sa, with the komal/tivra variant flagged.
const DEVANAGARI: { letter: string; variant: "komal" | "tivra" | null }[] = [
  { letter: "सा", variant: null },
  { letter: "रे", variant: "komal" },
  { letter: "रे", variant: null },
  { letter: "ग", variant: "komal" },
  { letter: "ग", variant: null },
  { letter: "म", variant: null },
  { letter: "म", variant: "tivra" },
  { letter: "प", variant: null },
  { letter: "ध", variant: "komal" },
  { letter: "ध", variant: null },
  { letter: "नि", variant: "komal" },
  { letter: "नि", variant: null },
];

export function sargamDevanagari(semitonesAboveSa: number) {
  return DEVANAGARI[mod12(semitonesAboveSa)];
}

/** Semitone offsets (above Sa) of the seven shuddha swaras. */
export const SHUDDHA_OFFSETS = [0, 2, 4, 5, 7, 9, 11];

export interface NoteInfo {
  /** Continuous MIDI number, e.g. 69.5 is a quarter tone above A4. */
  midi: number;
  /** Nearest equal-tempered MIDI note. */
  nearestMidi: number;
  western: string;
  sargam: string;
  /** Offset of the nearest note above Sa, 0-11. */
  semitonesAboveSa: number;
  octave: number;
  /** Offset from the nearest note, -50..50. Negative is flat. */
  cents: number;
}

export function frequencyToMidi(frequency: number): number {
  return 69 + 12 * Math.log2(frequency / 440);
}

export function midiToFrequency(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function mod12(n: number): number {
  return ((n % 12) + 12) % 12;
}

export function westernName(pitchClass: number): string {
  return WESTERN[mod12(pitchClass)];
}

export function sargamName(semitonesAboveSa: number): string {
  return SARGAM[mod12(semitonesAboveSa)];
}

export function sargamOctaveMark(semitone: number): string {
  const octave = Math.floor(semitone / 12);
  if (octave <= 0) return "";
  if (octave === 1) return "′";
  return "″";
}

export function sargamWithOctave(semitone: number): string {
  return sargamName(semitone) + sargamOctaveMark(semitone);
}

/** @param saPitchClass 0-11, where 0 = C. */
export function describeFrequency(frequency: number, saPitchClass: number): NoteInfo {
  const midi = frequencyToMidi(frequency);
  const nearestMidi = Math.round(midi);
  const pitchClass = mod12(nearestMidi);
  return {
    midi,
    nearestMidi,
    western: WESTERN[pitchClass],
    sargam: SARGAM[mod12(pitchClass - saPitchClass)],
    semitonesAboveSa: mod12(pitchClass - saPitchClass),
    octave: Math.floor(nearestMidi / 12) - 1,
    cents: (midi - nearestMidi) * 100,
  };
}
