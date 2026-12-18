import { Logger } from '@nestjs/common';

export interface ConnectionEntry {
  upstream: string;
  userId: number | null;
  createdAt: Date;
  method: string;
  rpc: string | null;
  httpStatus: number | null;
  interrupted: boolean;
  result: string | null;
  error: string | null;
  protocol: string | null;
  ip: string;
  durationMs: number;
}

interface Queryable {
  query(sql: string, params: unknown[]): Promise<unknown>;
}

/** Writes one connection_log row per MCP request; a failed insert is logged, never thrown. */
export class ConnectionLogStore {
  private pending = 0;
  private skipping = false;

  constructor(
    private readonly db: Queryable,
    private readonly logger: Pick<Logger, 'error'> = new Logger(ConnectionLogStore.name),
    private readonly maxPending = 100,
  ) {}

  async record(e: ConnectionEntry): Promise<void> {
    if (this.pending >= this.maxPending) {
      if (!this.skipping) this.logger.error(`Connection log insert skipped: ${this.pending} inserts pending`);
      this.skipping = true;
      return;
    }
    this.skipping = false;
    this.pending++;
    const params = [e.upstream, e.userId, e.createdAt, e.method, e.rpc, e.httpStatus, e.interrupted ? 1 : 0, e.result, e.error, e.protocol, e.ip, Math.max(0, Math.round(e.durationMs))];
    try {
      await this.db.query(
        'INSERT INTO connection_log (upstream, user_id, created_at, method, rpc, http_status, interrupted, result, error, protocol, ip, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params,
      );
    } catch (error) {
      this.logger.error(`Connection log insert failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.pending--;
    }
  }

  async prune(days: number): Promise<number> {
    const result = (await this.db.query('DELETE FROM connection_log WHERE created_at < NOW(3) - INTERVAL ? DAY', [days])) as { affectedRows?: number } | undefined;
    return result?.affectedRows ?? 0;
  }
}
