export type RateDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

/** In memory sliding window of tool calls per user, valid for a single process. */
export class ToolCallRateLimiter {
  private readonly calls = new Map<number, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  take(userId: number, count: number): RateDecision {
    if (count === 0) return { allowed: true };
    const now = this.now();
    const recent = (this.calls.get(userId) ?? []).filter((t) => t > now - this.windowMs);
    if (recent.length + count > this.limit) {
      this.store(userId, recent);
      const freeAt = count > this.limit ? now + this.windowMs : recent[recent.length + count - this.limit - 1]! + this.windowMs;
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((freeAt - now) / 1000)) };
    }
    for (let i = 0; i < count; i++) recent.push(now);
    this.store(userId, recent);
    return { allowed: true };
  }

  private store(userId: number, recent: number[]): void {
    if (recent.length === 0) this.calls.delete(userId);
    else this.calls.set(userId, recent);
  }
}
