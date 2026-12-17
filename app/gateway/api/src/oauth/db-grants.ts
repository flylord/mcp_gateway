import type { DataSource } from 'typeorm';
import type { UpstreamGrants } from './authorize.js';

/** Grants from the user_upstreams table. */
export class DbUpstreamGrants implements UpstreamGrants {
  constructor(private readonly db: DataSource) {}

  async isAllowed(userId: number, upstream: string): Promise<boolean> {
    const rows = await this.db.query('SELECT 1 FROM user_upstreams WHERE user_id = ? AND upstream_name = ?', [userId, upstream]);
    return rows.length > 0;
  }
}
