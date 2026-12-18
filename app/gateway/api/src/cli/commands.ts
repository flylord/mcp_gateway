import type { ConnectionLogStore } from '../connection-log-store.js';
import type { UserAdmin } from './user-admin.js';

export interface Io {
  out(line: string): void;
}

interface Command {
  args: string[];
  optional?: boolean;
  run(admin: UserAdmin, args: string[], io: Io, logs?: Pick<ConnectionLogStore, 'prune'>): Promise<void>;
}

export const COMMANDS: Record<string, Command> = {
  'logs:prune': {
    args: [],
    async run(_admin, _args, { out }, logs) {
      if (!logs) throw new Error('logs:prune needs the connection log store');
      out(`Deleted ${await logs.prune(30)} connection log rows older than 30 days`);
    },
  },
  'user:create': {
    args: ['email'],
    async run(admin, [email], { out }) {
      const { username, link } = await admin.createUser(email!);
      out(`Created user ${username}`);
      out(`Activation link (valid 72 hours): ${link}`);
    },
  },
  'user:reset-password': {
    args: ['username'],
    async run(admin, [username], { out }) {
      out(`Password of ${username} cleared and tokens revoked`);
      out(`Activation link (valid 72 hours): ${await admin.resetPassword(username!)}`);
    },
  },
  'user:reset-totp': {
    args: ['username'],
    async run(admin, [username], { out }) {
      out(`TOTP of ${username} cleared and tokens revoked`);
      out(`Activation link (valid 72 hours): ${await admin.resetTotp(username!)}`);
    },
  },
  'user:disable': {
    args: ['username'],
    async run(admin, [username], { out }) {
      await admin.disable(username!);
      out(`Disabled ${username} and revoked its tokens`);
    },
  },
  'user:enable': {
    args: ['username'],
    async run(admin, [username], { out }) {
      await admin.enable(username!);
      out(`Enabled ${username}`);
    },
  },
  'user:unlock': {
    args: ['username'],
    async run(admin, [username], { out }) {
      await admin.unlock(username!);
      out(`Unlocked ${username}`);
    },
  },
  'user:list': {
    args: [],
    async run(admin, _args, { out }) {
      const users = await admin.list();
      if (users.length === 0) out('No users');
      for (const u of users) {
        const status = [u.disabled ? 'disabled' : 'active', u.admin ? 'admin' : '', u.locked ? 'locked' : ''].filter(Boolean).join(', ');
        out(`${u.username}\t${status}\tfailed=${u.failedLogins}\tupstreams=${u.upstreams.join(',') || '(none)'}\tcreated=${u.createdAt.toISOString()}`);
      }
    },
  },
  'tokens:revoke-all': {
    args: ['username'],
    optional: true,
    async run(admin, [username], { out }) {
      const count = await admin.revokeAllTokens(username);
      out(`Revoked ${count} refresh tokens${username ? ` of ${username}` : ''} and invalidated all access tokens`);
    },
  },
};

export async function runCommand(admin: UserAdmin, argv: string[], io: Io, logs?: Pick<ConnectionLogStore, 'prune'>): Promise<void> {
  const [name, ...args] = argv;
  const command = name ? COMMANDS[name] : undefined;
  if (!command) {
    throw new Error(`Unknown command: ${name ?? '(none)'}. Available: ${Object.keys(COMMANDS).join(', ')}`);
  }
  const wrongCount = command.optional ? args.length > command.args.length : args.length !== command.args.length;
  if (wrongCount) {
    const usage = command.args.map((a) => (command.optional ? `[${a}]` : `<${a}>`)).join(' ');
    throw new Error(`Usage: ${name}${usage ? ` ${usage}` : ''}`);
  }
  await command.run(admin, args, io, logs);
}
