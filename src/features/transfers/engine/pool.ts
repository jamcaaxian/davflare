/**
 * Request pool shared by every transfer: limits requests in flight AND bytes in flight, so six
 * small photos and one 50 MB part can share the connection fairly while two large parts never
 * pile up behind each other. A request larger than the byte budget still runs when the pool is
 * otherwise empty (it would starve forever otherwise).
 *
 * Waiters are admitted in FIFO order, but a waiter that does not fit the byte budget does not
 * block smaller ones behind it.
 */

export interface PoolLimits {
  maxRequests: number
  maxBytes: number
}

export type Release = () => void

interface Waiter {
  bytes: number
  resolve: (release: Release) => void
  reject: (reason: unknown) => void
  signal?: AbortSignal
  onAbort?: () => void
}

export function abortError(): DOMException {
  return new DOMException("Aborted", "AbortError")
}

export function isAbortError(error: unknown): boolean {
  return (error as { name?: string } | null)?.name === "AbortError"
}

export class RequestPool {
  private limits: PoolLimits
  private active = 0
  private activeBytes = 0
  private waiters: Waiter[] = []
  private held = false

  constructor(limits: PoolLimits) {
    this.limits = limits
  }

  get stats() {
    return {
      active: this.active,
      activeBytes: this.activeBytes,
      waiting: this.waiters.length,
    }
  }

  /** Hold admissions (e.g. while offline); in-flight requests are unaffected. */
  setHeld(held: boolean): void {
    this.held = held
    if (!held) this.drain()
  }

  /** Resolves with a release function once a slot (and the bytes) are available. */
  acquire(bytes: number, signal?: AbortSignal): Promise<Release> {
    if (signal?.aborted) return Promise.reject(abortError())
    return new Promise<Release>((resolve, reject) => {
      const waiter: Waiter = {
        bytes: Math.max(0, bytes),
        resolve,
        reject,
        signal,
      }
      if (signal) {
        waiter.onAbort = () => {
          const index = this.waiters.indexOf(waiter)
          if (index >= 0) this.waiters.splice(index, 1)
          reject(abortError())
        }
        signal.addEventListener("abort", waiter.onAbort, { once: true })
      }
      this.waiters.push(waiter)
      this.drain()
    })
  }

  private fits(bytes: number): boolean {
    if (this.active >= this.limits.maxRequests) return false
    if (this.active === 0) return true
    return this.activeBytes + bytes <= this.limits.maxBytes
  }

  private drain(): void {
    if (this.held) return
    let index = 0
    while (
      index < this.waiters.length &&
      this.active < this.limits.maxRequests
    ) {
      const waiter = this.waiters[index]
      if (!this.fits(waiter.bytes)) {
        index++
        continue
      }
      this.waiters.splice(index, 1)
      if (waiter.signal && waiter.onAbort)
        waiter.signal.removeEventListener("abort", waiter.onAbort)
      this.active++
      this.activeBytes += waiter.bytes
      let released = false
      waiter.resolve(() => {
        if (released) return
        released = true
        this.active--
        this.activeBytes -= waiter.bytes
        this.drain()
      })
    }
  }
}
