import { describe, expect, it } from "vitest";
import { tuningFor } from "./sensitivity";

describe("tuningFor", () => {
  it("lowers the gate as level sensitivity rises", () => {
    const low = tuningFor({ level: 0, tolerance: 50 });
    const high = tuningFor({ level: 100, tolerance: 50 });
    expect(high.minGate).toBeLessThan(low.minGate);
    expect(high.margin).toBeLessThan(low.margin);
  });

  it("loosens the pitch threshold as tolerance rises", () => {
    expect(tuningFor({ level: 50, tolerance: 100 }).yinThreshold).toBeGreaterThan(
      tuningFor({ level: 50, tolerance: 0 }).yinThreshold,
    );
  });

  it("clamps out-of-range values", () => {
    expect(tuningFor({ level: 500, tolerance: -5 })).toEqual(tuningFor({ level: 100, tolerance: 0 }));
  });
});
