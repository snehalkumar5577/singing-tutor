export interface Sensitivity {
  /** 0-100. Higher picks up quieter singing (lower level gate). */
  level: number;
  /** 0-100. Higher accepts less clean pitches (looser YIN threshold). */
  tolerance: number;
}

export const DEFAULT_SENSITIVITY: Sensitivity = { level: 60, tolerance: 50 };

export interface Tuning {
  margin: number;
  minGate: number;
  yinThreshold: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function tuningFor({ level, tolerance }: Sensitivity): Tuning {
  const l = Math.max(0, Math.min(100, level)) / 100;
  const t = Math.max(0, Math.min(100, tolerance)) / 100;
  return {
    margin: lerp(3, 1.1, l),
    // geometric, so each slider step is a similar loudness change
    minGate: 0.002 * (0.0003 / 0.002) ** l,
    yinThreshold: lerp(0.1, 0.3, t),
  };
}
