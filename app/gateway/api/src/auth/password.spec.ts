import { generatePassword, hashPassword, verifyPassword } from './password.js';

describe('password', () => {
  it('hashes with argon2id and verifies', async () => {
    const hashed = await hashPassword('correct horse');
    expect(hashed.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hashed, 'correct horse')).toBe(true);
    expect(await verifyPassword(hashed, 'wrong')).toBe(false);
  });

  it('returns false for a malformed hash', async () => {
    expect(await verifyPassword('not a hash', 'x')).toBe(false);
  });

  it('generates distinct url safe passwords', () => {
    const a = generatePassword();
    expect(a).toMatch(/^[A-Za-z0-9_-]{24}$/);
    expect(generatePassword()).not.toBe(a);
  });
});
