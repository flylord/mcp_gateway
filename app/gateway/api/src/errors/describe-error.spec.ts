import { appLocation, describeError } from './describe-error.js';

describe('describeError', () => {
  it('gives message, causes and the place in our code on one line', () => {
    const error = new Error('TOTP secret unreadable', { cause: new TypeError('bad tag') });
    const line = describeError(error);
    expect(line).toMatch(/^TOTP secret unreadable; caused by TypeError: bad tag; at src\/errors\/describe-error\.spec\.ts:\d+$/);
    expect(line).not.toContain('\n');
  });

  it('skips node_modules and node internals when locating the error', () => {
    const error = new Error('x');
    error.stack = 'Error: x\n    at f (node:internal/crypto/cipher:204:29)\n    at g (file:///srv/app/node_modules/a/b.js:1:1)\n    at h (file:///srv/app/dist/auth/login-service.js:28:63)';
    expect(appLocation(error)).toMatch(/srv\/app\/dist\/auth\/login-service\.js:28$/);
  });

  it('describes thrown values that are not errors', () => {
    expect(describeError('boom')).toBe('Non-error thrown: boom');
  });
});
