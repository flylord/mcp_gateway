import { randomBytes } from 'node:crypto';
import { CREDENTIAL_KEY_VERSION, openCredential, sealCredential } from './credential-box.js';

describe('credential box', () => {
  const key = randomBytes(32);
  const box = sealCredential(key, 7, 'b2b', 'secret');

  it('round trips for the same user and upstream', () => {
    expect(openCredential(key, 7, 'b2b', { credential: box, key_version: CREDENTIAL_KEY_VERSION })).toBe('secret');
  });

  it('fails when the record is moved to another upstream', () => {
    expect(() => openCredential(key, 7, 'ponude', { credential: box, key_version: CREDENTIAL_KEY_VERSION })).toThrow();
  });

  it('fails when the record is moved to another user', () => {
    expect(() => openCredential(key, 8, 'b2b', { credential: box, key_version: CREDENTIAL_KEY_VERSION })).toThrow();
  });

  it('rejects an unknown key version', () => {
    expect(() => openCredential(key, 7, 'b2b', { credential: box, key_version: CREDENTIAL_KEY_VERSION + 1 })).toThrow(/key version/);
  });
});
