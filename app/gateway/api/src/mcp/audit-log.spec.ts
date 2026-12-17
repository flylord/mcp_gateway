import { AuditLog } from './audit-log.js';

function fakeDb(fail?: Error) {
  const calls: [string, unknown[]][] = [];
  return {
    calls,
    query: async (sql: string, params: unknown[]) => {
      calls.push([sql, params]);
      if (fail) throw fail;
    },
  };
}

describe('AuditLog', () => {
  const entry = { userId: 7, upstream: 'up', startedAt: new Date(1000), durationMs: 12, status: 'ok' };

  it('inserts one row per tool call with only user, upstream, tool, time, duration and status', async () => {
    const db = fakeDb();
    await new AuditLog(db).record(entry, [{ tool: 'echo' }, { tool: undefined }]);
    expect(db.calls).toHaveLength(1);
    const [sql, params] = db.calls[0]!;
    expect(sql).toContain('INSERT INTO audit_log (user_id, upstream, tool, started_at, duration_ms, status)');
    expect(params).toEqual([7, 'up', 'echo', new Date(1000), 12, 'ok', 7, 'up', null, new Date(1000), 12, 'ok']);
  });

  it('skips the insert when there are no tool calls', async () => {
    const db = fakeDb();
    await new AuditLog(db).record(entry, []);
    expect(db.calls).toHaveLength(0);
  });

  it('logs a failed insert instead of throwing', async () => {
    const errors: string[] = [];
    const log = new AuditLog(fakeDb(new Error('db down')), { error: (m: string) => void errors.push(m) });
    await expect(log.record(entry, [{ tool: 'echo' }])).resolves.toBeUndefined();
    expect(errors).toEqual([expect.stringContaining('db down')]);
  });
});
