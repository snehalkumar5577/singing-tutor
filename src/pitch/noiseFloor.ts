export function rms(buffer: Float32Array): number {
  let energy = 0;
  for (let i = 0; i < buffer.length; i++) energy += buffer[i] * buffer[i];
  return Math.sqrt(energy / buffer.length);
}

/**
 * Tracks the room's background level so quiet singing still passes while
 * steady noise does not. Singing must exceed the floor by `margin`.
 */
export class NoiseFloor {
  private floor: number;

  constructor(
    initial = 0.003,
    public margin = 2.5,
    public minGate = 0.0015,
  ) {
    this.floor = initial;
  }

  get gate(): number {
    return Math.max(this.floor * this.margin, this.minGate);
  }

  /** Call with every frame's RMS; only non-singing frames should move the floor down quickly. */
  update(level: number, singing: boolean): void {
    if (singing) return;
    if (level < this.floor) this.floor += (level - this.floor) * 0.2; // follow drops fast
    else this.floor += (level - this.floor) * 0.01; // follow rises slowly
  }
}
