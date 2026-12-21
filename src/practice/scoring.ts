export const ON_PITCH_CENTS = 20;
export const SCORE_RANGE_CENTS = 50;

export function centsToScore(cents: number): number {
  return Math.round(100 * Math.max(0, 1 - Math.abs(cents) / SCORE_RANGE_CENTS));
}

export function meanScore(scores: readonly number[]): number | null {
  if (scores.length === 0) return null;
  let total = 0;
  for (const score of scores) total += score;
  return total / scores.length;
}

export function meanSignedCents(deviations: readonly (number | null)[]): number | null {
  let total = 0;
  let count = 0;
  for (const deviation of deviations) {
    if (deviation === null) continue;
    total += deviation;
    count += 1;
  }
  return count === 0 ? null : total / count;
}

export function meanAbsCents(deviations: readonly (number | null)[]): number | null {
  let total = 0;
  let count = 0;
  for (const deviation of deviations) {
    if (deviation === null) continue;
    total += Math.abs(deviation);
    count += 1;
  }
  return count === 0 ? null : total / count;
}

export function formatSignedCents(cents: number): string {
  const rounded = Math.round(cents);
  if (rounded === 0) return "0¢";
  return rounded > 0 ? `+${rounded}¢` : `-${Math.abs(rounded)}¢`;
}

export function describeCents(cents: number | null): string {
  if (cents === null) return "";
  const rounded = Math.sign(cents) * Math.round(Math.abs(cents));
  if (Math.abs(rounded) <= 5) return "centered";
  return rounded < 0 ? `${Math.abs(rounded)}¢ flat` : `${rounded}¢ sharp`;
}

export function describeOverallDeviation(deviations: readonly (number | null)[]): string {
  const meanAbs = meanAbsCents(deviations);
  if (meanAbs === null) return "";
  const roundedAbs = Math.round(meanAbs);
  if (roundedAbs <= 5) return "centered";
  const meanSigned = meanSignedCents(deviations);
  if (meanSigned === null) return "";
  const roundedSigned = Math.sign(meanSigned) * Math.round(Math.abs(meanSigned));
  if (Math.abs(roundedSigned) <= 5) return `${roundedAbs}¢ off on average`;
  return describeCents(meanSigned);
}
