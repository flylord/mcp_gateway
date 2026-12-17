import { Logger } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { parseUpstreamRow, type Upstream, type UpstreamRow } from './upstreams.js';

const COLUMNS = 'name, type, url, auth_type, auth_header, auth_mode, rest_config, updated_at';

/** Upstreams read from the upstreams table on every call; invalid rows are logged and skipped. */
export class UpstreamStore {
  constructor(
    private readonly db: DataSource,
    private readonly logger: Pick<Logger, 'warn'> = new Logger(UpstreamStore.name),
  ) {}

  async list(): Promise<Upstream[]> {
    const rows: UpstreamRow[] = await this.db.query(`SELECT ${COLUMNS} FROM upstreams ORDER BY name`);
    return rows.flatMap((row) => this.parse(row) ?? []);
  }

  async get(name: string): Promise<Upstream | undefined> {
    const rows: UpstreamRow[] = await this.db.query(`SELECT ${COLUMNS} FROM upstreams WHERE name = ?`, [name]);
    return rows[0] === undefined ? undefined : this.parse(rows[0]);
  }

  private parse(row: UpstreamRow): Upstream | undefined {
    try {
      return parseUpstreamRow(row);
    } catch (error) {
      this.logger.warn(`Skipping invalid upstream: ${(error as Error).message}`);
      return undefined;
    }
  }
}
