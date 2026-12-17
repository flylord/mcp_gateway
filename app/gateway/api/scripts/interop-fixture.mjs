import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { hashPassword } from '../dist/auth/password.js';
import { totpCode } from '../dist/auth/totp.js';
import { seal } from '../dist/crypto/secret-box.js';

const key = randomBytes(32);
const plain = 'node secret';
const aad = JSON.stringify(['user_credential', 7, 'b2b']);
const totpSecret = randomBytes(20);
const totpTime = 1765700000;
const fixture = {
  key: key.toString('base64'),
  plain,
  box: seal(key, Buffer.from(plain)).toString('base64'),
  aad,
  box_aad: seal(key, Buffer.from(plain), Buffer.from(aad)).toString('base64'),
  password: 'node password',
  hash: await hashPassword('node password'),
  totp_secret: totpSecret.toString('base64'),
  totp_time: totpTime,
  totp_code: totpCode(totpSecret, totpTime * 1000),
};
writeFileSync(new URL('../../../ui/tests/fixtures/node-interop.json', import.meta.url), `${JSON.stringify(fixture, null, 2)}\n`);
