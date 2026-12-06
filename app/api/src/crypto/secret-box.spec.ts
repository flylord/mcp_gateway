import { randomBytes } from 'node:crypto';
import { open, seal } from './secret-box.js';

describe('secret box', () => {
  const key = randomBytes(32);

  it('round trips', () => {
    const box = seal(key, Buffer.from('secret'));
    expect(box.includes(Buffer.from('secret'))).toBe(false);
    expect(open(key, box).toString()).toBe('secret');
  });

  it('rejects a wrong key or tampered data', () => {
    const box = seal(key, Buffer.from('secret'));
    expect(() => open(randomBytes(32), box)).toThrow();
    box[box.length - 1]! ^= 1;
    expect(() => open(key, box)).toThrow();
  });
});

describe('secret box with associated data', () => {
  const key = randomBytes(32);

  it('opens only with the same associated data', () => {
    const box = seal(key, Buffer.from('secret'), Buffer.from('a'));
    expect(open(key, box, Buffer.from('a')).toString()).toBe('secret');
    expect(() => open(key, box, Buffer.from('b'))).toThrow();
    expect(() => open(key, box)).toThrow();
  });
});
