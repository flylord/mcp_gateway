import { base32Decode, base32Encode, generateTotpSecret, totpCode, totpUri, verifyTotp } from './totp.js';

describe('totp', () => {
  const rfcSecret = Buffer.from('12345678901234567890');

  it('round trips base32', () => {
    expect(base32Encode(rfcSecret)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(base32Decode('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ').equals(rfcSecret)).toBe(true);
  });

  it('matches RFC 6238 SHA1 vectors (6 digits)', () => {
    expect(totpCode(rfcSecret, 59_000)).toBe('287082');
    expect(totpCode(rfcSecret, 1_111_111_109_000)).toBe('081804');
    expect(totpCode(rfcSecret, 20_000_000_000_000)).toBe('353130');
  });

  it('generates a 20 byte secret', () => {
    expect(generateTotpSecret()).toHaveLength(20);
  });

  it('builds an otpauth URI', () => {
    const text = totpUri(rfcSecret, 'alice', 'https://gw.example.com');
    expect(text.startsWith('otpauth://totp/gw.example.com:alice?')).toBe(true);
    const uri = new URL(text);
    expect(uri.searchParams.get('secret')).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(uri.searchParams.get('issuer')).toBe('gw.example.com');
  });

  it('verifies a code within one step either side', () => {
    expect(verifyTotp(rfcSecret, '287082', 59_000)).toBe(true);
    expect(verifyTotp(rfcSecret, '287082', 89_000)).toBe(true);
    expect(verifyTotp(rfcSecret, '287082', 29_000)).toBe(true);
    expect(verifyTotp(rfcSecret, '287082', 120_000)).toBe(false);
    expect(verifyTotp(rfcSecret, '28708', 59_000)).toBe(false);
    expect(verifyTotp(rfcSecret, ' 287 082 ', 59_000)).toBe(true);
  });
});
