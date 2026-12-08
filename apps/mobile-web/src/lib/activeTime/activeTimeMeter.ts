/**
 * Active time in the app (ADR-0126 §6): a minute counts when the user did something in it; a pause of more than
 * five minutes does not count. Pure, so the rule is tested without timers or a DOM.
 */
export const MAX_GAP_MS = 5 * 60_000
/** The most minutes one report may carry; the API takes 1..5 per call. */
export const MAX_MINUTES_PER_REPORT = 5

export class ActiveTimeMeter {
  private lastInputAt: number | null = null
  private pendingMs = 0

  /** An input at `now`: the time since the previous input counts when it was at most five minutes. */
  input(now: number): void {
    if (this.lastInputAt !== null) {
      const gap = now - this.lastInputAt
      if (gap > 0 && gap <= MAX_GAP_MS) this.pendingMs += gap
    }
    this.lastInputAt = now
  }

  /** The whole minutes ready to report (at most five), taken off the pending time; the rest waits. */
  take(): number {
    const minutes = Math.min(MAX_MINUTES_PER_REPORT, Math.floor(this.pendingMs / 60_000))
    this.pendingMs -= minutes * 60_000
    return minutes
  }

  /** A new tax year or a stop: the pending time is dropped, the next input starts fresh. */
  reset(): void {
    this.lastInputAt = null
    this.pendingMs = 0
  }
}
