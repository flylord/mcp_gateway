import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { DataSource } from 'typeorm';

export interface RefreshGrant {
  userId: number;
  clientId: string;
  resource: string;
  scope: string | undefined;
}

export type RotateResult = { kind: 'ok'; grant: RefreshGrant; familyId: string } | { kind: 'invalid' } | { kind: 'reused' };

interface RefreshRow {
  family_id: string;
  user_id: number;
  client_id: string;
  resource: string;
  scope: string | null;
  rotated_at: Date | null;
}

function hash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Opaque 30 day refresh tokens stored by hash, rotated on every use; reuse revokes the family. */
export class DbRefreshTokenStore {
  constructor(private readonly db: DataSource) {}

  async issue(grant: RefreshGrant, familyId: string = randomUUID()): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.query('DELETE FROM refresh_tokens WHERE expires_at < NOW(3) - INTERVAL 1 DAY');
    await this.db.query(
      `INSERT INTO refresh_tokens (token_hash, family_id, user_id, client_id, resource, scope, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, NOW(3), NOW(3) + INTERVAL 30 DAY)`,
      [hash(token), familyId, grant.userId, grant.clientId, grant.resource, grant.scope ?? null],
    );
    return token;
  }

  /** Marks the token rotated once; a second use of a rotated token revokes its whole family. */
  async rotate(token: string): Promise<RotateResult> {
    const key = hash(token);
    const result = await this.db.query(
      'UPDATE refresh_tokens SET rotated_at = NOW(3) WHERE token_hash = ? AND rotated_at IS NULL AND revoked_at IS NULL AND expires_at > NOW(3)',
      [key],
    );
    const rows: RefreshRow[] = await this.db.query('SELECT family_id, user_id, client_id, resource, scope, rotated_at FROM refresh_tokens WHERE token_hash = ?', [key]);
    const row = rows[0];
    if (row === undefined) return { kind: 'invalid' };
    if (result.affectedRows !== 1) {
      if (row.rotated_at === null) return { kind: 'invalid' };
      await this.revokeFamily(row.family_id);
      return { kind: 'reused' };
    }
    return {
      kind: 'ok',
      familyId: row.family_id,
      grant: { userId: row.user_id, clientId: row.client_id, resource: row.resource, scope: row.scope ?? undefined },
    };
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.db.query('UPDATE refresh_tokens SET revoked_at = NOW(3) WHERE family_id = ? AND revoked_at IS NULL', [familyId]);
  }
}
