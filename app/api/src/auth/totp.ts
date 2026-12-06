import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const STEP_MS = 30_000;
const DIGITS = 6;

export function base32Encode(data: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of data) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(text: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const char of text.replace(/=+$/, '').toUpperCase()) {
    const index = ALPHABET.indexOf(char);
    if (index < 0) throw new Error('Invalid base32 character');
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret(): Buffer {
  return randomBytes(20);
}

/** RFC 6238 code (SHA1, 30 s step, 6 digits) for the given time in milliseconds. */
export function totpCode(secret: Buffer, timeMs: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs / STEP_MS)));
  const mac = createHmac('sha1', secret).update(counter).digest();
  const offset = mac[mac.length - 1]! & 15;
  const binary = mac.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** DIGITS).padStart(DIGITS, '0');
}

/** Accepts the code of the current step or one step either side. */
export function verifyTotp(secret: Buffer, code: string, timeMs: number): boolean {
  const given = Buffer.from(code.replace(/\s/g, ''));
  if (given.length !== DIGITS) return false;
  let ok = false;
  for (const offset of [-1, 0, 1]) {
    if (timeMs + offset * STEP_MS < 0) continue;
    ok = timingSafeEqual(given, Buffer.from(totpCode(secret, timeMs + offset * STEP_MS))) || ok;
  }
  return ok;
}

export function totpUri(secret: Buffer, username: string, issuer: string): string {
  const label = new URL(issuer).host;
  const params = new URLSearchParams({ secret: base32Encode(secret), issuer: label, algorithm: 'SHA1', digits: String(DIGITS), period: '30' });
  return `otpauth://totp/${encodeURIComponent(label)}:${encodeURIComponent(username)}?${params}`;
}
