import QRCode from 'qrcode';
import type { UserAdmin } from './user-admin.js';

export interface Io {
  out(line: string): void;
  askSecret(question: string): Promise<string>;
}

interface Command {
  args: string[];
  optional?: boolean;
  run(admin: UserAdmin, args: string[], io: Io): Promise<void>;
}

export const COMMANDS: Record<string, Command> = {
  'user:create': {
    args: ['email'],
    async run(admin, [email], { out, askSecret }) {
      const password = await askSecret('Password: ');
      if ((await askSecret('Repeat password: ')) !== password) {
        throw new Error('The passwords do not match');
      }
      const { username, totpUri } = await admin.createUser(email!, password);
      out(`Created user ${username}`);
      out(`TOTP URI: ${totpUri}`);
      out('Scan with an authenticator app:');
      out(await QRCode.toString(totpUri, { type: 'terminal', small: true }));
    },
  },
  'user:reset-password': {
    args: ['username'],
    async run(admin, [username], { out }) {
      out(`New temporary password for ${username}: ${await admin.resetPassword(username!)}`);
    },
  },
  'user:reset-totp': {
    args: ['username'],
    async run(admin, [username], { out }) {
      out(`New TOTP URI for ${username}: ${await admin.resetTotp(username!)}`);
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
  'user:grant': {
    args: ['username', 'upstream'],
    async run(admin, [username, upstream], { out }) {
      await admin.grant(username!, upstream!);
      out(`Granted ${upstream} to ${username}`);
    },
  },
  'user:revoke': {
    args: ['username', 'upstream'],
    async run(admin, [username, upstream], { out }) {
      const removed = await admin.revoke(username!, upstream!);
      out(removed ? `Revoked ${upstream} from ${username}` : `${username} had no grant for ${upstream}`);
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

export async function runCommand(admin: UserAdmin, argv: string[], io: Io): Promise<void> {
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
  await command.run(admin, args, io);
}
