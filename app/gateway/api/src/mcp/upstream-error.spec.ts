import { upstreamErrorReason } from './upstream-error.js';

describe('upstreamErrorReason', () => {
  it('uses the innermost cause message', () => {
    const error = new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:1'), { code: 'ECONNREFUSED' }) });
    expect(upstreamErrorReason(error)).toBe('connect ECONNREFUSED 127.0.0.1:1');
  });

  it('falls back to the code and strips URL credentials', () => {
    expect(upstreamErrorReason({ code: 'ENOTFOUND' })).toBe('ENOTFOUND');
    expect(upstreamErrorReason(new Error('bad https://user:pass@x.example.com/mcp'))).toBe('bad https://x.example.com/mcp');
  });

  it('reads errors from another realm by shape', () => {
    expect(upstreamErrorReason({ message: 'fetch failed', cause: { message: '', code: 'ECONNREFUSED' } })).toBe('ECONNREFUSED');
  });

  it('caps the reason at 255 characters', () => {
    expect(upstreamErrorReason(new Error('x'.repeat(400)))).toHaveLength(255);
  });
});
