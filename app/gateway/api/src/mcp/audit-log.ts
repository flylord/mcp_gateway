import { Logger } from '@nestjs/common';
import type { ToolCall } from './tool-calls.js';

export interface AuditEntry {
  userId: number;
  upstream: string;
  startedAt: Date;
  durationMs: number;
  status: string;
}

interface Queryable {
  query(sql: string, params: unknown[]): Promise<unknown>;
}

/** Writes one audit_log row per tool call; a failed insert is logged, never thrown. */
export class AuditLog {
  constructor(
    private readonly db: Queryable,
    private readonly logger: Pick<Logger, 'error'> = new Logger(AuditLog.name),
  ) {}

  async record(entry: AuditEntry, calls: ToolCall[]): Promise<void> {
    if (calls.length === 0) return;
    const params = calls.flatMap((c) => [entry.userId, entry.upstream, c.tool ?? null, entry.startedAt, Math.max(0, Math.round(entry.durationMs)), entry.status]);
    const values = calls.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
    try {
      await this.db.query(`INSERT INTO audit_log (user_id, upstream, tool, started_at, duration_ms, status) VALUES ${values}`, params);
    } catch (e) {
      this.logger.error(`Audit insert failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}
