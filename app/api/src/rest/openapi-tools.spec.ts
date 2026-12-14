import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'yaml';
import type { Upstream } from '../config/upstreams.js';
import { buildOpenApiTools, loadOpenApiSpec, OpenApiToolSource } from './openapi-tools.js';

const fixture = resolve(process.cwd(), 'test/fixtures/openapi-pets.yaml');
const options = { timeoutMs: 2000, maxResponseBytes: 10_000 };

const updatedAt = new Date('2026-12-14T10:00:00Z');

function upstream(url: string, operations: string[], descriptions: Record<string, string> = {}): Upstream {
  return { name: 'pets', type: 'rest', url, auth: { type: 'bearer', mode: 'shared' }, openapi: { spec: `${url}/pets.yaml`, operations, descriptions }, updatedAt };
}

describe('OpenAPI tools', () => {
  let server: Server;
  let base: string;
  const seen: { method?: string; url?: string; body: string; trace?: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, body, trace: req.headers['x-trace'] as string | undefined });
        if (req.url === '/pets.yaml') {
          res.end(readFileSync(fixture, 'utf8'));
          return;
        }
        if (req.url === '/openapi.yaml') {
          res.end('openapi: 3.1.0\ninfo: { title: t, version: "1" }\npaths: {}\n');
          return;
        }
        res.statusCode = req.url?.startsWith('/api/pets/missing') ? 404 : 200;
        res.end(JSON.stringify({ path: req.url }));
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((done) => server.close(() => done()));
  });

  beforeEach(() => {
    seen.length = 0;
  });

  it('exposes only allowed operations with schemas, descriptions and readOnlyHint', async () => {
    const spec = await loadOpenApiSpec(`${base}/pets.yaml`, 1000);
    const tools = buildOpenApiTools(upstream(`${base}/api`, ['listPets', 'getPet', 'createPet'], { getPet: 'Fetch one pet by id' }), spec, options);
    expect(tools.map((t) => t.definition.name)).toEqual(['listPets', 'getPet', 'createPet']);
    const [list, get, create] = tools.map((t) => t.definition);
    expect(list).toEqual({
      name: 'listPets',
      description: 'List pets',
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'integer', description: 'Max items' },
          tag: { type: 'array', items: { type: 'string' } },
          'X-Trace': { type: 'string' },
        },
      },
      annotations: { readOnlyHint: true },
    });
    expect(get).toMatchObject({ description: 'Fetch one pet by id', inputSchema: { required: ['petId'] }, annotations: { readOnlyHint: true } });
    expect(create!.annotations).toEqual({ readOnlyHint: false });
    expect(create!.inputSchema.required).toEqual(['body']);
    expect(create!.inputSchema.properties!.body).toMatchObject({
      type: 'object',
      required: ['name'],
      properties: { nickname: { type: ['string', 'null'] }, parent: {} },
    });
  });

  it('calls the API with arguments split by location', async () => {
    const spec = await loadOpenApiSpec(`${base}/pets.yaml`, 1000);
    seen.length = 0;
    const [list, get, create] = buildOpenApiTools(upstream(`${base}/api`, ['listPets', 'getPet', 'createPet']), spec, options);
    const ctx = { upstream: upstream(`${base}/api`, []), credential: { name: 'Authorization', value: 'Bearer k' }, signal: new AbortController().signal };

    expect(await list!.call({ limit: 2, tag: ['a', 'b'], 'X-Trace': 't', unknown: 1 }, ctx)).toEqual({ content: [{ type: 'text', text: '{"path":"/api/pets?limit=2&tag=a&tag=b"}' }] });
    expect(seen[0]!.trace).toBe('t');
    await create!.call({ body: { name: 'Rex' } }, ctx);
    expect(seen[1]).toMatchObject({ method: 'POST', url: '/api/pets', body: '{"name":"Rex"}' });
    expect((await get!.call({ petId: 'missing' }, ctx)).isError).toBe(true);
  });

  it('rejects an allowed operation that the spec lacks', async () => {
    const spec = await loadOpenApiSpec(`${base}/pets.yaml`, 1000);
    expect(() => buildOpenApiTools(upstream(base, ['nope']), spec, options)).toThrow('pets: operation nope is not in the OpenAPI spec');
  });

  it('loads a spec from a URL and rejects other versions', async () => {
    expect((await loadOpenApiSpec(`${base}/openapi.yaml`, 1000)).openapi).toBe('3.1.0');
    await expect(loadOpenApiSpec(`${base}/api/pets`, 1000)).rejects.toThrow('only OpenAPI 3.0 and 3.1 are supported');
    await expect(loadOpenApiSpec(`${base}/api/pets/missing`, 1000)).rejects.toThrow(`cannot read OpenAPI spec ${base}/api/pets/missing: HTTP 404`);
  });

  it('source answers only for upstreams with an openapi block', async () => {
    const withSpec = upstream(base, ['deletePet']);
    const plain: Upstream = { name: 'plain', type: 'rest', url: base, auth: { type: 'bearer', mode: 'per_user' }, updatedAt };
    const source = new OpenApiToolSource(options);
    expect((await source.tools(withSpec))!.map((t) => t.definition.name)).toEqual(['deletePet']);
    expect(await source.tools(plain)).toBeUndefined();
  });

  it('source accepts an inline spec', async () => {
    const inline = { ...upstream(base, ['deletePet']), openapi: { spec: parse(readFileSync(fixture, 'utf8')) as Record<string, unknown>, operations: ['deletePet'], descriptions: {} } };
    expect((await new OpenApiToolSource(options).tools(inline))!.map((t) => t.definition.name)).toEqual(['deletePet']);
  });
});
