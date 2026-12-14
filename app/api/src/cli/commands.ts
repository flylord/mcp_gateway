import type { UserAdmin } from './user-admin.js';

type Out = (line: string) => void;

interface Command {
  args: string[];
  optional?: boolean;
  flags?: string[];
  usage?: string;
  run(admin: UserAdmin, args: string[], out: Out, flags: Set<string>): Promise<void>;
}

export const COMMANDS: Record<string, Command> = {
  'user:create': {
    args: ['username'],
    flags: ['--admin'],
    async run(admin, [username], out, flags) {
      const isAdmin = flags.has('--admin');
      const { password, totpUri } = await admin.createUser(username!, isAdmin);
      out(`Created ${isAdmin ? 'admin' : 'user'} ${username}`);
      out(`Temporary password: ${password}`);
      out(`TOTP URI: ${totpUri}`);
    },
  },
  'user:reset-password': {
    args: ['username'],
    async run(admin, [username], out) {
      out(`New temporary password for ${username}: ${await admin.resetPassword(username!)}`);
    },
  },
  'user:reset-totp': {
    args: ['username'],
    async run(admin, [username], out) {
      out(`New TOTP URI for ${username}: ${await admin.resetTotp(username!)}`);
    },
  },
  'user:disable': {
    args: ['username'],
    async run(admin, [username], out) {
      await admin.disable(username!);
      out(`Disabled ${username} and revoked its tokens`);
    },
  },
  'user:enable': {
    args: ['username'],
    async run(admin, [username], out) {
      await admin.enable(username!);
      out(`Enabled ${username}`);
    },
  },
  'user:unlock': {
    args: ['username'],
    async run(admin, [username], out) {
      await admin.unlock(username!);
      out(`Unlocked ${username}`);
    },
  },
  'user:set-admin': {
    args: ['username', '0|1'],
    async run(admin, [username, value], out) {
      if (value !== '0' && value !== '1') throw new Error('Usage: user:set-admin <username> <0|1>');
      await admin.setAdmin(username!, value === '1');
      out(value === '1' ? `${username} is now an admin` : `${username} is no longer an admin`);
    },
  },
  'user:list': {
    args: [],
    async run(admin, _args, out) {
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
    async run(admin, [username, upstream], out) {
      await admin.grant(username!, upstream!);
      out(`Granted ${upstream} to ${username}`);
    },
  },
  'user:revoke': {
    args: ['username', 'upstream'],
    async run(admin, [username, upstream], out) {
      const removed = await admin.revoke(username!, upstream!);
      out(removed ? `Revoked ${upstream} from ${username}` : `${username} had no grant for ${upstream}`);
    },
  },
  'tokens:revoke-all': {
    args: ['username'],
    optional: true,
    async run(admin, [username], out) {
      const count = await admin.revokeAllTokens(username);
      out(`Revoked ${count} refresh tokens${username ? ` of ${username}` : ''} and invalidated all access tokens`);
    },
  },
};

export async function runCommand(admin: UserAdmin, argv: string[], out: Out): Promise<void> {
  const [name, ...rest] = argv;
  const command = name ? COMMANDS[name] : undefined;
  if (!command) throw new Error(`Unknown command: ${name ?? '(none)'}. Available: ${Object.keys(COMMANDS).join(', ')}`);
  const flags = new Set(rest.filter((a) => a.startsWith('--')));
  const args = rest.filter((a) => !a.startsWith('--'));
  const badFlag = [...flags].some((f) => !(command.flags ?? []).includes(f));
  if (badFlag || (command.optional ? args.length > command.args.length : args.length !== command.args.length)) {
    const usage = [...command.args.map((a) => (command.optional ? `[${a}]` : `<${a}>`)), ...(command.flags ?? []).map((f) => `[${f}]`)].join(' ');
    throw new Error(`Usage: ${name}${usage ? ` ${usage}` : ''}`);
  }
  await command.run(admin, args, out, flags);
}
