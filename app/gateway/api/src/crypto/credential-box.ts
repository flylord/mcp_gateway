import { open, seal } from './secret-box.js';

export const CREDENTIAL_KEY_VERSION = 1;

export interface StoredCredential {
  credential: Buffer;
  key_version: number;
}

function aad(userId: number, upstream: string): Buffer {
  return Buffer.from(JSON.stringify(['user_credential', userId, upstream]), 'utf8');
}

/** Seals a user's upstream secret bound to that user and upstream. */
export function sealCredential(key: Buffer, userId: number, upstream: string, secret: string): Buffer {
  return seal(key, Buffer.from(secret, 'utf8'), aad(userId, upstream));
}

export function openCredential(key: Buffer, userId: number, upstream: string, stored: StoredCredential): string {
  if (stored.key_version !== CREDENTIAL_KEY_VERSION) throw new Error(`Unsupported credential key version ${stored.key_version}`);
  return open(key, stored.credential, aad(userId, upstream)).toString('utf8');
}
