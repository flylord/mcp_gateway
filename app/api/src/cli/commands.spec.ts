import { runCommand } from './commands.js';
import type { UserAdmin } from './user-admin.js';

function fn<A extends unknown[], R>(impl: (...args: A) => R) {
  const calls: A[] = [];
  return Object.assign((...args: A) => {
    calls.push(args);
    return impl(...args);
  }, { calls });
}

function fakeAdmin() {
  return {
    createUser: fn(async (..._: unknown[]) => ({ username: 'alice@example.com', password: 'pw', totpUri: 'otpauth://x' })),
    resetPassword: fn(async (..._: unknown[]) => 'pw2'),
    resetTotp: fn(async (..._: unknown[]) => 'otpauth://y'),
    disable: fn(async (..._: unknown[]) => undefined),
    enable: fn(async (..._: unknown[]) => undefined),
    unlock: fn(async (..._: unknown[]) => undefined),
    grant: fn(async (..._: unknown[]) => undefined),
    revoke: fn(async (..._: unknown[]) => false),
    list: fn(async (..._: unknown[]) => [
      { username: 'alice', admin: true, disabled: false, locked: true, failedLogins: 5, upstreams: ['b2b'], createdAt: new Date('2026-01-02T03:04:05Z') },
    ]),
    revokeAllTokens: fn(async (..._: unknown[]) => 3),
  };
}

async function run(args: string[]) {
  const admin = fakeAdmin();
  const lines: string[] = [];
  await runCommand(admin as unknown as UserAdmin, args, (line) => lines.push(line));
  return { admin, out: lines.join('\n') };
}

describe('runCommand', () => {
  it('creates a user and prints password, TOTP URI and QR code', async () => {
    const { admin, out } = await run(['user:create', 'alice@example.com']);
    expect(admin.createUser.calls).toContainEqual(['alice@example.com', undefined]);
    expect(out).toContain('pw');
    expect(out).toContain('otpauth://x');
    expect(out).toContain('▀');
  });

  it('passes a chosen password to user:create', async () => {
    const { admin } = await run(['user:create', '--password', 'admin123', 'alice@example.com']);
    expect(admin.createUser.calls).toContainEqual(['alice@example.com', 'admin123']);
  });

  it('rejects an unknown option or a missing option value', async () => {
    await expect(run(['user:create', 'alice@example.com', '--admin', 'x'])).rejects.toThrow('Unknown option');
    await expect(run(['user:create', 'alice@example.com', '--password'])).rejects.toThrow('Missing value');
  });

  it('dispatches grant and revoke with upstream', async () => {
    const { admin } = await run(['user:grant', 'alice', 'b2b']);
    expect(admin.grant.calls).toContainEqual(['alice', 'b2b']);
    const revoked = await run(['user:revoke', 'alice', 'b2b']);
    expect(revoked.out).toContain('had no grant');
  });

  it('revokes tokens for all or one user', async () => {
    expect((await run(['tokens:revoke-all'])).admin.revokeAllTokens.calls).toContainEqual([undefined]);
    const one = await run(['tokens:revoke-all', 'alice']);
    expect(one.admin.revokeAllTokens.calls).toContainEqual(['alice']);
    expect(one.out).toContain('3');
  });

  it('lists users', async () => {
    const { out } = await run(['user:list']);
    expect(out).toContain('alice');
    expect(out).toContain('locked');
    expect(out).toContain('b2b');
  });

  it('rejects missing arguments and unknown commands', async () => {
    await expect(run(['user:create'])).rejects.toThrow('Usage: user:create <email> [--password <password>]');
    await expect(run(['user:grant', 'alice'])).rejects.toThrow('Usage: user:grant <username> <upstream>');
    await expect(run(['nope'])).rejects.toThrow('Unknown command: nope');
  });

  it('has no admin commands; admins are created in the admin app', async () => {
    await expect(run(['user:create', 'alice@example.com', '--admin'])).rejects.toThrow('Unknown option for user:create: --admin');
    await expect(run(['user:set-admin', 'alice', '1'])).rejects.toThrow('Unknown command: user:set-admin');
  });

  it('shows the admin flag in the list', async () => {
    expect((await run(['user:list'])).out).toContain('alice\tactive, admin, locked');
  });
});
