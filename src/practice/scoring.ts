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
