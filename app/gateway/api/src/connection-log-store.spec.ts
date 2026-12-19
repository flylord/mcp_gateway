import { ConnectionLogStore, type ConnectionEntry } from './connection-log-store.js';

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

const entry: ConnectionEntry = {
  upstream: 'pm', userId: 7, createdAt: new Date(1000), method: 'POST', rpc: 'tools/call', tool: 'echo', httpStatus: 200,
  interrupted: false, result: null, error: null, protocol: '2025-06-18', ip: '192.0.2.1', durationMs: 12,
  requestHeaders: { accept: 'application/json' }, requestBody: '{}',
};

describe('ConnectionLogStore', () => {
  it('inserts one row with every field in column order', async () => {
    const db = fakeDb();
    await new ConnectionLogStore(db).record(entry);
    const [sql, params] = db.calls[0]!;
    expect(sql).toContain('INSERT INTO connection_log (upstream, user_id, created_at, method, rpc, tool, http_status, interrupted, result, error, protocol, ip, request_headers, request_body, duration_ms)');
    expect(params).toEqual(['pm', 7, new Date(1000), 'POST', 'tools/call', 'echo', 200, 0, null, null, '2025-06-18', '192.0.2.1', '{"accept":"application/json"}', '{}', 12]);
  });

  it('logs a failed insert instead of throwing', async () => {
    const errors: string[] = [];
    const store = new ConnectionLogStore(fakeDb(new Error('db down')), { error: (m: string) => void errors.push(m) });
    await expect(store.record(entry)).resolves.toBeUndefined();
    expect(errors).toEqual(['Connection log insert failed: db down']);
  });

  it('drops rows while too many inserts are pending', async () => {
    let calls = 0;
    const db = { query: () => { calls++; return new Promise<unknown>(() => undefined); } };
    const errors: string[] = [];
    const store = new ConnectionLogStore(db, { error: (m: string) => void errors.push(m) }, 2);
    void store.record(entry);
    void store.record(entry);
    await store.record(entry);
    await store.record(entry);
    expect(calls).toBe(2);
    expect(errors).toEqual(['Connection log insert skipped: 2 inserts pending']);
  });
});
