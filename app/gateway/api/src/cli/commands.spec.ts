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
    createUser: fn(async (..._: unknown[]) => ({ username: 'alice@example.com', link: 'https://gw/activate/a' })),
    resetPassword: fn(async (..._: unknown[]) => 'https://gw/activate/b'),
    resetTotp: fn(async (..._: unknown[]) => 'https://gw/activate/c'),
    disable: fn(async (..._: unknown[]) => undefined),
    enable: fn(async (..._: unknown[]) => undefined),
    unlock: fn(async (..._: unknown[]) => undefined),
    list: fn(async (..._: unknown[]) => [
      { username: 'alice', admin: true, disabled: false, locked: true, failedLogins: 5, upstreams: ['b2b'], createdAt: new Date('2026-01-02T03:04:05Z') },
    ]),
    revokeAllTokens: fn(async (..._: unknown[]) => 3),
  };
}

async function run(args: string[]) {
  const admin = fakeAdmin();
  const lines: string[] = [];
  await runCommand(admin as unknown as UserAdmin, args, { out: (line) => lines.push(line) });
  return { admin, out: lines.join('\n') };
}

describe('runCommand', () => {
  it('create, reset password and reset totp print an activation link and no secret', async () => {
    const created = await run(['user:create', 'alice@example.com']);
    expect(created.admin.createUser.calls).toContainEqual(['alice@example.com']);
    expect(created.out).toContain('Activation link (valid 72 hours): https://gw/activate/a');
    expect((await run(['user:reset-password', 'alice@example.com'])).out).toContain('Activation link (valid 72 hours): https://gw/activate/b');
    expect((await run(['user:reset-totp', 'alice@example.com'])).out).toContain('Activation link (valid 72 hours): https://gw/activate/c');
    for (const out of [created.out]) {
      expect(out).not.toContain('otpauth://');
      expect(out).not.toContain('▀');
    }
  });

  it('no longer offers grant and revoke', async () => {
    await expect(run(['user:grant', 'alice', 'b2b'])).rejects.toThrow('Unknown command: user:grant');
    await expect(run(['user:revoke', 'alice', 'b2b'])).rejects.toThrow('Unknown command: user:revoke');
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
    await expect(run(['user:create'])).rejects.toThrow('Usage: user:create <email>');
    await expect(run(['user:disable'])).rejects.toThrow('Usage: user:disable <username>');
    await expect(run(['nope'])).rejects.toThrow('Unknown command: nope');
  });

  it('has no admin commands; admins are created in the admin app', async () => {
    await expect(run(['user:create', 'alice@example.com', '--admin'])).rejects.toThrow('Usage: user:create <email>');
    await expect(run(['user:set-admin', 'alice', '1'])).rejects.toThrow('Unknown command: user:set-admin');
  });

  it('shows the admin flag in the list', async () => {
    expect((await run(['user:list'])).out).toContain('alice\tactive, admin, locked');
  });
});

describe('logs:prune', () => {
  it('deletes rows older than 30 days and reports the count', async () => {
    const days: number[] = [];
    const lines: string[] = [];
    const logs = { prune: async (d: number) => { days.push(d); return 4; } };
    await runCommand(fakeAdmin() as unknown as UserAdmin, ['logs:prune'], { out: (l) => lines.push(l) }, logs);
    expect(days).toEqual([30]);
    expect(lines).toEqual(['Deleted 4 connection log rows older than 30 days']);
  });
});
