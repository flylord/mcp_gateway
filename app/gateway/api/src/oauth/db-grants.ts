import type { DataSource } from 'typeorm';
import type { UpstreamGrants } from './authorize.js';

/** A user may use an upstream only when the user owns it. */
export class DbUpstreamGrants implements UpstreamGrants {
  constructor(private readonly db: DataSource) {}

  async isAllowed(userId: number, upstream: string): Promise<boolean> {
    const rows = await this.db.query('SELECT 1 FROM upstreams WHERE owner_id = ? AND name = ?', [userId, upstream]);
    return rows.length > 0;
  }
}
