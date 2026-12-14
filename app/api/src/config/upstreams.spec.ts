import { parseUpstreamRow, type UpstreamRow } from './upstreams.js';

const updated = new Date('2026-12-14T10:00:00Z');

function row(partial: Partial<UpstreamRow>): UpstreamRow {
  return { name: 'a', type: 'mcp', url: 'http://localhost:3001/mcp', auth_type: 'bearer', auth_header: null, auth_mode: 'per_user', rest_config: null, updated_at: updated, ...partial };
}

describe('parseUpstreamRow', () => {
  it('parses an mcp bearer row', () => {
    expect(parseUpstreamRow(row({ auth_mode: 'shared' }))).toEqual({
      name: 'a',
      type: 'mcp',
      url: 'http://localhost:3001/mcp',
      auth: { type: 'bearer', mode: 'shared' },
      updatedAt: updated,
    });
  });

  it('requires auth_header for api_key', () => {
    expect(() => parseUpstreamRow(row({ auth_type: 'api_key' }))).toThrow('auth_header is required for api_key');
  });

  it('keeps auth_header for api_key', () => {
    expect(parseUpstreamRow(row({ auth_type: 'api_key', auth_header: 'X-Api-Key' })).auth).toEqual({ type: 'api_key', header: 'X-Api-Key', mode: 'per_user' });
  });

  it('parses a rest row with an openapi URL given as a JSON string', () => {
    const parsed = parseUpstreamRow(row({ type: 'rest', rest_config: '{"openapi":{"spec":"https://x/spec.yaml","operations":["a","a"]}}' }));
    expect(parsed.openapi).toEqual({ spec: 'https://x/spec.yaml', operations: ['a'], descriptions: {} });
  });

  it('parses a rest row with an inline spec object', () => {
    const spec = { openapi: '3.0.0', paths: {} };
    expect(parseUpstreamRow(row({ type: 'rest', rest_config: { openapi: { spec, operations: ['a'] } } })).openapi?.spec).toEqual(spec);
  });

  it('rejects a spec file path', () => {
    expect(() => parseUpstreamRow(row({ type: 'rest', rest_config: { openapi: { spec: 'specs/a.yaml', operations: ['a'] } } }))).toThrow(
      'must be an http(s) URL or an inline spec',
    );
  });

  it('rejects rest_config on an mcp row', () => {
    expect(() => parseUpstreamRow(row({ rest_config: { tools: [] } }))).toThrow('rest_config is only allowed with type rest');
  });

  it('rejects broken rest_config JSON', () => {
    expect(() => parseUpstreamRow(row({ type: 'rest', rest_config: '{' }))).toThrow('rest_config is not valid JSON');
  });

  it('reports every field problem', () => {
    const run = () => parseUpstreamRow(row({ name: 'Bad Name', url: 'ftp://x', auth_type: 'oauth' as never, auth_mode: 'maybe' as never }));
    expect(run).toThrow('name');
    expect(run).toThrow('url');
    expect(run).toThrow('auth_type');
    expect(run).toThrow('auth_mode');
  });
});
