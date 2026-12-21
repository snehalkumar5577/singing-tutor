import { describe, expect, it } from "vitest";
import {
  centsToScore,
  describeCents,
  describeOverallDeviation,
  formatSignedCents,
  meanAbsCents,
  meanScore,
  meanSignedCents,
  ON_PITCH_CENTS,
  SCORE_RANGE_CENTS,
} from "./scoring";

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

describe("meanSignedCents", () => {
  it("returns null for an empty list or only nulls", () => {
    expect(meanSignedCents([])).toBeNull();
    expect(meanSignedCents([null, null])).toBeNull();
  });

  it("averages signed non-null values and preserves direction", () => {
    expect(meanSignedCents([20])).toBe(20);
    expect(meanSignedCents([20, -10])).toBe(5);
    expect(meanSignedCents([-20, -20])).toBe(-20);
    expect(meanSignedCents([20, null, -40])).toBe(-10);
    expect(meanSignedCents([null, 0])).toBe(0);
  });
});

describe("meanAbsCents", () => {
  it("returns null for an empty list or only nulls", () => {
    expect(meanAbsCents([])).toBeNull();
    expect(meanAbsCents([null, null])).toBeNull();
  });

  it("averages absolute non-null values", () => {
    expect(meanAbsCents([20])).toBe(20);
    expect(meanAbsCents([20, -40])).toBe(30);
    expect(meanAbsCents([null, -10, 10])).toBe(10);
  });
});

describe("formatSignedCents", () => {
  it("formats zero and near-zero without a sign", () => {
    expect(formatSignedCents(0)).toBe("0¢");
    expect(formatSignedCents(-0)).toBe("0¢");
    expect(formatSignedCents(0.4)).toBe("0¢");
    expect(formatSignedCents(-0.4)).toBe("0¢");
  });

  it("formats positive and negative values with ASCII signs", () => {
    expect(formatSignedCents(12)).toBe("+12¢");
    expect(formatSignedCents(12.6)).toBe("+13¢");
    expect(formatSignedCents(-12)).toBe("-12¢");
    expect(formatSignedCents(-12.6)).toBe("-13¢");
    expect(formatSignedCents(-0.6)).toBe("-1¢");
  });
});

describe("describeCents", () => {
  it("returns empty string for null", () => {
    expect(describeCents(null)).toBe("");
  });

  it("treats rounded |cents| <= 5 as centered", () => {
    expect(describeCents(0)).toBe("centered");
    expect(describeCents(5)).toBe("centered");
    expect(describeCents(-5)).toBe("centered");
    expect(describeCents(5.4)).toBe("centered");
    expect(describeCents(-5.4)).toBe("centered");
  });

  it("describes rounding sharp and flat directions at ±6", () => {
    expect(describeCents(6)).toBe("6¢ sharp");
    expect(describeCents(-6)).toBe("6¢ flat");
    expect(describeCents(5.5)).toBe("6¢ sharp");
    expect(describeCents(-5.5)).toBe("6¢ flat");
    expect(describeCents(-20.4)).toBe("20¢ flat");
  });
});

describe("describeOverallDeviation", () => {
  it("returns empty string when no note has a deviation", () => {
    expect(describeOverallDeviation([])).toBe("");
    expect(describeOverallDeviation([null, null])).toBe("");
  });

  it("calls the overall result centered when the mean absolute error is small", () => {
    expect(describeOverallDeviation([4, -3])).toBe("centered");
    expect(describeOverallDeviation([5, -5])).toBe("centered");
  });

  it("reports off on average when signed errors cancel", () => {
    expect(describeOverallDeviation([20, -20])).toBe("20¢ off on average");
    expect(describeOverallDeviation([-127, 0, 43])).toBe("28¢ flat");
    expect(describeOverallDeviation([-127, 0, 0, 127])).toBe("64¢ off on average");
  });

  it("reports a consistent direction when the mean signed error is not near zero", () => {
    expect(describeOverallDeviation([20, 22])).toBe("21¢ sharp");
    expect(describeOverallDeviation([-20, -22])).toBe("21¢ flat");
    expect(describeOverallDeviation([20, null, -10])).toBe("15¢ off on average");
  });
});
