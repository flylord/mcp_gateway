import { ToolCallRateLimiter } from './rate-limiter.js';

describe('ToolCallRateLimiter', () => {
  let now = 0;
  const limiter = () => new ToolCallRateLimiter(3, 60_000, () => now);

  beforeEach(() => (now = 1_000_000));

  it('allows calls up to the limit and rejects the next one', () => {
    const l = limiter();
    expect(l.take(1, 1)).toEqual({ allowed: true });
    expect(l.take(1, 2)).toEqual({ allowed: true });
    expect(l.take(1, 1)).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });

  it('rejects a batch that does not fit whole and does not count it', () => {
    const l = limiter();
    l.take(1, 2);
    expect(l.take(1, 2).allowed).toBe(false);
    expect(l.take(1, 1).allowed).toBe(true);
  });

  it('frees a slot once the oldest call leaves the window', () => {
    const l = limiter();
    l.take(1, 1);
    now += 20_000;
    l.take(1, 2);
    now += 30_000;
    expect(l.take(1, 1)).toEqual({ allowed: false, retryAfterSeconds: 10 });
    now += 10_000;
    expect(l.take(1, 1).allowed).toBe(true);
  });

  it('keeps users apart and treats zero calls as allowed', () => {
    const l = limiter();
    l.take(1, 3);
    expect(l.take(2, 3).allowed).toBe(true);
    expect(l.take(1, 0).allowed).toBe(true);
  });

  it('rejects a batch larger than the limit', () => {
    expect(limiter().take(1, 4)).toEqual({ allowed: false, retryAfterSeconds: 60 });
  });
});
