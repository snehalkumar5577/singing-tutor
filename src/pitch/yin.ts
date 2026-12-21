// Single-threaded scratch buffer for the CMNDF; grown on demand to avoid
// allocating a Float32Array on every frame.
let cmndfScratch = new Float32Array(0);

function cmndfBuffer(length: number): Float32Array {
  if (cmndfScratch.length < length) cmndfScratch = new Float32Array(length);
  return cmndfScratch;
}

export interface PitchResult {
  frequency: number;
  /** 0..1, higher means a cleaner periodic signal. */
  confidence: number;
}

export interface YinOptions {
  minFrequency?: number;
  maxFrequency?: number;
  /** CMNDF dip below this counts as a pitch (YIN paper suggests 0.1-0.15). */
  threshold?: number;
  /** RMS below this is treated as silence. */
  silenceRms?: number;
}

/**
 * Monophonic pitch detection (YIN). Returns null when the frame is silent
 * or has no clearly periodic component.
 */
export function detectPitch(
  buffer: Float32Array,
  sampleRate: number,
  options: YinOptions = {},
): PitchResult | null {
  const {
    minFrequency = 70,
    maxFrequency = 1200,
    threshold = 0.15,
    silenceRms = 0.01,
  } = options;

  const window = Math.floor(buffer.length / 2);
  const tauMin = Math.max(2, Math.floor(sampleRate / maxFrequency));
  const tauMax = Math.min(window - 1, Math.ceil(sampleRate / minFrequency));
  if (tauMax <= tauMin) return null;

  let energy = 0;
  for (let i = 0; i < buffer.length; i++) energy += buffer[i] * buffer[i];
  if (Math.sqrt(energy / buffer.length) < silenceRms) return null;

  // Difference function, then cumulative mean normalised difference.
  // Every entry 0..tauMax is overwritten below before being read.
  const cmndf = cmndfBuffer(tauMax + 1);
  cmndf[0] = 1;
  let runningSum = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    let sum = 0;
    for (let j = 0; j < window; j++) {
      const delta = buffer[j] - buffer[j + tau];
      sum += delta * delta;
    }
    runningSum += sum;
    cmndf[tau] = runningSum === 0 ? 1 : (sum * tau) / runningSum;
  }

  // First dip below the threshold, walked down to its local minimum.
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmndf[t] < threshold) {
      while (t + 1 <= tauMax && cmndf[t + 1] < cmndf[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau === -1) return null;

  // Parabolic interpolation around the minimum for sub-sample accuracy.
  let refined = tau;
  if (tau > 1 && tau < tauMax) {
    const a = cmndf[tau - 1];
    const b = cmndf[tau];
    const c = cmndf[tau + 1];
    const denom = a - 2 * b + c;
    if (denom !== 0) refined = tau + (a - c) / (2 * denom);
  }

  return {
    frequency: sampleRate / refined,
    confidence: Math.max(0, Math.min(1, 1 - cmndf[tau])),
  };
}
