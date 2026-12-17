import type { DataSource } from 'typeorm';
import { UpstreamStore } from './upstream-store.js';

const updated = new Date('2026-12-14T10:00:00Z');
const good = (name: string) => ({ name, type: 'mcp', url: 'http://localhost/mcp', auth_type: 'bearer', auth_header: null, auth_mode: 'per_user', rest_config: null, updated_at: updated });

function storeWith(rows: object[]) {
  const warnings: string[] = [];
  const db = { query: async (_sql: string, params?: unknown[]) => (params ? rows.filter((r) => (r as { name: string }).name === params[0]) : rows) };
  return { store: new UpstreamStore(db as unknown as DataSource, { warn: (m: string) => warnings.push(m) }), warnings };
}

describe('UpstreamStore', () => {
  it('lists valid rows and skips a broken one with a warning', async () => {
    const { store, warnings } = storeWith([good('a'), { ...good('b'), type: 'rest', rest_config: '{' }, good('c')]);
    expect((await store.list()).map((u) => u.name)).toEqual(['a', 'c']);
    expect(warnings.join()).toContain('rest_config is not valid JSON');
  });

  it('gets one upstream by name', async () => {
    const { store } = storeWith([good('a')]);
    expect((await store.get('a'))?.url).toBe('http://localhost/mcp');
  });

  it('returns undefined for an unknown name', async () => {
    const { store } = storeWith([good('a')]);
    expect(await store.get('zzz')).toBeUndefined();
  });
});
