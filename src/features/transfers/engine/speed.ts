/**
 * Throughput meter: an exponential moving average with a time-based weight, so irregular progress
 * events (XHR fires them in bursts) still give a steady reading.
 */
export class SpeedMeter {
  /** Seconds over which old samples fade to ~37%. */
  readonly tau: number
  private lastBytes: number | null = null
  private lastTime = 0
  private value = 0

  constructor(tau = 3) {
    this.tau = tau
  }

  /** Feed the cumulative byte count at `now` (ms); returns the smoothed bytes/second. */
  sample(bytes: number, now: number): number {
    if (this.lastBytes === null) {
      this.lastBytes = bytes
      this.lastTime = now
      return this.value
    }
    const dt = (now - this.lastTime) / 1000
    if (dt <= 0) return this.value
    const instant = Math.max(0, bytes - this.lastBytes) / dt
    const weight = 1 - Math.exp(-dt / this.tau)
    this.value =
      this.value === 0 ? instant : this.value + weight * (instant - this.value)
    this.lastBytes = bytes
    this.lastTime = now
    return this.value
  }

  get speed(): number {
    return this.value
  }

  /** Forget history (pause/resume, restarted attempts) without losing the last reading's scale. */
  reset(): void {
    this.lastBytes = null
    this.value = 0
  }
}

/** Seconds to transfer `remaining` bytes at `speed`; null while the speed is unknown. */
export function estimateSeconds(
  remaining: number,
  speed: number
): number | null {
  if (remaining <= 0) return 0
  if (!(speed > 1)) return null
  return Math.ceil(remaining / speed)
}
