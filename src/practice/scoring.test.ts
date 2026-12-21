import { describe, expect, it } from "vitest";
import { centsToScore, meanScore, ON_PITCH_CENTS, SCORE_RANGE_CENTS } from "./scoring";

describe("scoring", () => {
  it("exposes the shared constants", () => {
    expect(ON_PITCH_CENTS).toBe(20);
    expect(SCORE_RANGE_CENTS).toBe(50);
  });

  it("scores 100 at 0 cents and 0 at or beyond 50 cents", () => {
    expect(centsToScore(0)).toBe(100);
    expect(centsToScore(50)).toBe(0);
    expect(centsToScore(-50)).toBe(0);
    expect(centsToScore(51)).toBe(0);
    expect(centsToScore(-80)).toBe(0);
  });

  it("scores linearly with rounding across the range", () => {
    expect(centsToScore(20)).toBe(60);
    expect(centsToScore(-20)).toBe(60);
    expect(centsToScore(10)).toBe(80);
    expect(centsToScore(25)).toBe(50);
    expect(centsToScore(12.5)).toBe(75);
    expect(centsToScore(1)).toBe(98);
    expect(centsToScore(-1)).toBe(98);
    expect(centsToScore(33.3)).toBe(33);
    expect(centsToScore(33.4)).toBe(33);
  });
});

describe("meanScore", () => {
  it("returns null for an empty list", () => {
    expect(meanScore([])).toBeNull();
  });

  it("returns the arithmetic mean", () => {
    expect(meanScore([100])).toBe(100);
    expect(meanScore([100, 80])).toBe(90);
    expect(meanScore([100, 80, 75])).toBe(85);
    expect(meanScore([60, 60, 60])).toBe(60);
  });
});
