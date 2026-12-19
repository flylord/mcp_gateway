import { Logger } from '@nestjs/common';

export interface ConnectionEntry {
  upstream: string;
  userId: number | null;
  createdAt: Date;
  method: string;
  rpc: string | null;
  tool: string | null;
  requestHeaders: Record<string, string> | null;
  requestBody: string | null;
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
    const params = [e.upstream, e.userId, e.createdAt, e.method, e.rpc, e.tool, e.httpStatus, e.interrupted ? 1 : 0, e.result, e.error, e.protocol, e.ip, e.requestHeaders === null ? null : JSON.stringify(e.requestHeaders), e.requestBody, Math.max(0, Math.round(e.durationMs))];
    try {
      await this.db.query(
        'INSERT INTO connection_log (upstream, user_id, created_at, method, rpc, tool, http_status, interrupted, result, error, protocol, ip, request_headers, request_body, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        params,
      );
    } catch (error) {
      this.logger.error(`Connection log insert failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.pending--;
    }
  }
}
