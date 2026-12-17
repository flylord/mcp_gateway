import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { verifyPassword } from '../auth/password.js';
import { open } from './secret-box.js';

const fixture = JSON.parse(readFileSync(resolve(process.cwd(), 'test/fixtures/php-interop.json'), 'utf8')) as Record<string, string>;

describe('PHP interop', () => {
  it('opens a box sealed by PHP', () => {
    expect(open(Buffer.from(fixture.key!, 'base64'), Buffer.from(fixture.box!, 'base64')).toString('utf8')).toBe(fixture.plain);
  });

  it('verifies a password hashed by PHP', async () => {
    expect(await verifyPassword(fixture.hash!, fixture.password!)).toBe(true);
    expect(await verifyPassword(fixture.hash!, 'wrong')).toBe(false);
  });
});
