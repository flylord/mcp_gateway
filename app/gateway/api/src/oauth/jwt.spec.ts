import { signJwt, verifyJwt, JwtError } from './jwt.js';

const key = Buffer.alloc(32, 1);
const now = 1_000_000;
const claims = { iss: 'https://gw.example.com', aud: 'https://gw.example.com/mcp/b2b', sub: '7', iat: now, exp: now + 3600, gen: 0 };
const expected = { issuer: 'https://gw.example.com', audience: 'https://gw.example.com/mcp/b2b', now };

describe('jwt', () => {
  it('round trips HS256 claims', () => {
    expect(verifyJwt(signJwt(key, claims), key, expected)).toEqual(claims);
  });

  it('rejects a bad signature, wrong key and tampered payload', () => {
    const token = signJwt(key, claims);
    expect(() => verifyJwt(token, Buffer.alloc(32, 2), expected)).toThrow(JwtError);
    const [h, , s] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ ...claims, sub: '8' })).toString('base64url');
    expect(() => verifyJwt(`${h}.${forged}.${s}`, key, expected)).toThrow('signature');
    expect(() => verifyJwt('a.b', key, expected)).toThrow(JwtError);
  });

  it('rejects alg none and other algorithms', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'at+jwt' })).toString('base64url');
    const body = Buffer.from(JSON.stringify(claims)).toString('base64url');
    expect(() => verifyJwt(`${header}.${body}.`, key, expected)).toThrow('algorithm');
  });

  it('checks exp, aud and iss', () => {
    const token = signJwt(key, claims);
    expect(() => verifyJwt(token, key, { ...expected, now: now + 3600 })).toThrow('expired');
    expect(() => verifyJwt(token, key, { ...expected, audience: 'https://gw.example.com/mcp/ponude' })).toThrow('audience');
    expect(() => verifyJwt(token, key, { ...expected, issuer: 'https://other.example.com' })).toThrow('issuer');
  });
});
