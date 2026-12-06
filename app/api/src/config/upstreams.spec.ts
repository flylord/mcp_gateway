import { parseUpstreams } from './upstreams.js';

const env = { B2B_TOKEN: 'secret' };

describe('parseUpstreams', () => {
  it('parses shared and per user upstreams', () => {
    const yaml = `
upstreams:
  - name: b2b
    url: http://localhost:3001/mcp
    auth: { type: bearer, mode: shared, secret_env: B2B_TOKEN }
  - name: djia-builder
    url: https://example.com/wp-json/mcp
    auth: { type: basic, mode: per_user }
`;
    expect(parseUpstreams(yaml, env)).toEqual([
      { name: 'b2b', type: 'mcp', url: 'http://localhost:3001/mcp', auth: { type: 'bearer', mode: 'shared', secretEnv: 'B2B_TOKEN' } },
      { name: 'djia-builder', type: 'mcp', url: 'https://example.com/wp-json/mcp', auth: { type: 'basic', mode: 'per_user' } },
    ]);
  });

  it('rejects invalid YAML', () => {
    expect(() => parseUpstreams('upstreams: [', env)).toThrow('upstreams.yaml: invalid YAML');
  });

  it('requires a non empty upstreams list', () => {
    expect(() => parseUpstreams('upstreams: []', env)).toThrow('"upstreams" must be a non empty list');
  });

  it('reports every field error with its position', () => {
    const yaml = `
upstreams:
  - name: Bad Name
    url: ftp://x
    auth: { type: oauth, mode: maybe }
`;
    const run = () => parseUpstreams(yaml, env);
    expect(run).toThrow('upstreams[0].name');
    expect(run).toThrow('upstreams[0].url');
    expect(run).toThrow('upstreams[0].auth.type');
    expect(run).toThrow('upstreams[0].auth.mode');
  });

  it('rejects duplicate names', () => {
    const one = '  - { name: a, url: "https://a.test/mcp", auth: { type: bearer, mode: per_user } }\n';
    expect(() => parseUpstreams(`upstreams:\n${one}${one}`, env)).toThrow('duplicate name "a"');
  });

  it('requires secret_env for shared mode and the variable to be set', () => {
    const base = 'upstreams:\n  - { name: a, url: "https://a.test/mcp", auth: { type: bearer, mode: shared';
    expect(() => parseUpstreams(`${base} } }`, env)).toThrow('upstreams[0].auth.secret_env is required');
    expect(() => parseUpstreams(`${base}, secret_env: MISSING } }`, env)).toThrow('environment variable MISSING is not set');
  });

  it('forbids secret_env for per user mode', () => {
    expect(() => parseUpstreams('upstreams:\n  - { name: a, url: "https://a.test/mcp", auth: { type: bearer, mode: per_user, secret_env: B2B_TOKEN } }', env)).toThrow(
      'secret_env is only allowed with mode shared',
    );
  });

  it('parses api_key auth with its header and validates the header', () => {
    const base = 'upstreams:\n  - { name: a, url: "https://a.test/mcp", auth: { type: api_key, mode: per_user';
    expect(parseUpstreams(`${base}, header: X-Api-Key } }`, env)[0]!.auth).toEqual({ type: 'api_key', header: 'X-Api-Key', mode: 'per_user' });
    expect(() => parseUpstreams(`${base} } }`, env)).toThrow('upstreams[0].auth.header is required for type api_key');
    expect(() => parseUpstreams(`${base}, header: "bad header" } }`, env)).toThrow('upstreams[0].auth.header is required for type api_key');
    expect(() => parseUpstreams(`${base}, header: Content-Type } }`, env)).toThrow('upstreams[0].auth.header is required for type api_key');
    expect(() => parseUpstreams(base.replace('api_key', 'bearer') + ', header: X-Api-Key } }', env)).toThrow('auth.header is only allowed with type api_key');
  });

  it('parses a hand written tools block only for type rest', () => {
    const yaml = `
upstreams:
  - name: a
    type: rest
    url: https://a.test/api
    auth: { type: bearer, mode: per_user }
    tools:
      - name: get_item
        method: get
        path: /items/{id}
        parameters:
          - { name: id, in: path, type: integer }
`;
    expect(parseUpstreams(yaml, env)[0]!.tools).toEqual([
      { name: 'get_item', method: 'GET', path: '/items/{id}', readOnly: true, parameters: [{ name: 'id', in: 'path', type: 'integer', required: true }] },
    ]);
    expect(() => parseUpstreams(yaml.replace('type: rest', 'type: mcp'), env)).toThrow('upstreams[0].tools is only allowed with type rest');
  });

  it('accepts type rest and rejects unknown types', () => {
    const rest = parseUpstreams('upstreams:\n  - { name: a, type: rest, url: "https://a.test/api", auth: { type: bearer, mode: per_user } }', env);
    expect(rest[0]!.type).toBe('rest');
    expect(() => parseUpstreams('upstreams:\n  - { name: a, type: grpc, url: "https://a.test/api", auth: { type: bearer, mode: per_user } }', env)).toThrow(
      'upstreams[0].type must be mcp or rest',
    );
  });

  it('parses an openapi source and resolves a relative spec path against the base directory', () => {
    const yaml = `
upstreams:
  - name: pets
    type: rest
    url: https://api.test/v1
    auth: { type: bearer, mode: per_user }
    openapi:
      spec: specs/pets.yaml
      operations: [listPets, getPet]
      descriptions: { listPets: Lists pets }
`;
    expect(parseUpstreams(yaml, env, '/etc/gw')[0]!.openapi).toEqual({ spec: '/etc/gw/specs/pets.yaml', operations: ['listPets', 'getPet'], descriptions: { listPets: 'Lists pets' } });
    expect(parseUpstreams(yaml.replace('specs/pets.yaml', 'https://api.test/openapi.json'), env)[0]!.openapi!.spec).toBe('https://api.test/openapi.json');
  });

  it('validates the openapi source', () => {
    const base = 'upstreams:\n  - { name: a, type: rest, url: "https://a.test/api", auth: { type: bearer, mode: per_user }, openapi: ';
    expect(() => parseUpstreams(`${base}{ spec: x.yaml, operations: [] } }`, env)).toThrow('upstreams[0].openapi.operations must be a non empty list');
    expect(() => parseUpstreams(`${base}{ operations: [a] } }`, env)).toThrow('upstreams[0].openapi.spec must be');
    expect(() => parseUpstreams(`${base}{ spec: x.yaml, operations: [a], descriptions: { b: text } } }`, env)).toThrow('descriptions.b is not in operations');
    expect(() => parseUpstreams(base.replace('type: rest, ', '') + '{ spec: x.yaml, operations: [a] } }', env)).toThrow('openapi is only allowed with type rest');
  });
});
