import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Upstream } from '../config/upstreams.js';
import { buildUrl, executeRestCall } from './rest-call.js';
import type { RestToolContext } from './rest-tools.js';

interface Seen {
  method?: string;
  url?: string;
  headers: IncomingMessage['headers'];
  body: string;
}

describe('executeRestCall', () => {
  let server: Server;
  let base: string;
  let reply: (res: ServerResponse) => void;
  const seen: Seen[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body });
        reply(res);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    seen.length = 0;
    reply = (res) => res.end('{"ok":true}');
  });

  const context = (signal = new AbortController().signal): RestToolContext => ({
    upstream: { name: 'api', type: 'rest', url: base, auth: { type: 'bearer', mode: 'per_user' } } as Upstream,
    credential: { name: 'Authorization', value: 'Bearer secret' },
    signal,
  });
  const options = { timeoutMs: 2000, maxResponseBytes: 50 };

  it('builds the URL, headers and JSON body', async () => {
    const result = await executeRestCall(
      { method: 'POST', path: '/pets/{id}', pathParams: { id: 'a b' }, query: { tag: ['x', 'y'], limit: 2, skip: undefined }, headers: { 'X-Trace': 't1' }, body: { name: 'Rex' } },
      context(),
      options,
    );
    expect(result).toEqual({ content: [{ type: 'text', text: '{"ok":true}' }] });
    expect(seen[0]).toMatchObject({ method: 'POST', url: '/v1/pets/a%20b?tag=x&tag=y&limit=2', body: '{"name":"Rex"}' });
    expect(seen[0]!.headers).toMatchObject({ authorization: 'Bearer secret', 'x-trace': 't1', 'content-type': 'application/json', accept: 'application/json' });
  });

  it('sends an API key in its own header', async () => {
    await executeRestCall({ method: 'GET', path: '/pets' }, { ...context(), credential: { name: 'X-Api-Key', value: 'k1' } }, options);
    expect(seen[0]!.headers['x-api-key']).toBe('k1');
    expect(seen[0]!.headers.authorization).toBeUndefined();
  });

  it('maps an error status to a tool error with a short message', async () => {
    reply = (res) => {
      res.statusCode = 404;
      res.end('x'.repeat(2000));
    };
    const result = await executeRestCall({ method: 'GET', path: 'pets/1' }, context(), { ...options, maxResponseBytes: 10_000 });
    expect(result.isError).toBe(true);
    const text = (result.content[0] as { text: string }).text;
    expect(text.startsWith('HTTP 404 Not Found: xxx')).toBe(true);
    expect(text.length).toBeLessThan(600);
  });

  it('truncates a large response', async () => {
    reply = (res) => res.end('y'.repeat(500));
    const result = await executeRestCall({ method: 'GET', path: 'big' }, context(), options);
    expect((result.content[0] as { text: string }).text).toBe(`${'y'.repeat(50)}\n[response truncated at 50 bytes]`);
  });

  it('reports an empty success response', async () => {
    reply = (res) => {
      res.statusCode = 204;
      res.end();
    };
    expect(await executeRestCall({ method: 'DELETE', path: 'pets/1' }, context(), options)).toEqual({ content: [{ type: 'text', text: 'HTTP 204, empty response' }] });
  });

  it('times out as a tool error', async () => {
    reply = () => undefined;
    const result = await executeRestCall({ method: 'GET', path: 'slow' }, context(), { ...options, timeoutMs: 100 });
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: 'api: no response within 100 ms' }] });
  });

  it('reports a cancelled request', async () => {
    reply = () => undefined;
    const abort = new AbortController();
    setTimeout(() => abort.abort(), 50);
    expect((await executeRestCall({ method: 'GET', path: 'slow' }, context(abort.signal), options)).content).toEqual([{ type: 'text', text: 'Request cancelled' }]);
  });

  it('reports a missing path parameter without calling the API', async () => {
    const result = await executeRestCall({ method: 'GET', path: 'pets/{id}' }, context(), options);
    expect(result).toEqual({ isError: true, content: [{ type: 'text', text: 'Missing path parameter "id"' }] });
    expect(seen).toHaveLength(0);
  });

  it('keeps the base path when joining', () => {
    expect(buildUrl('https://a.test/api/', { path: '/x' }).href).toBe('https://a.test/api/x');
  });
});
