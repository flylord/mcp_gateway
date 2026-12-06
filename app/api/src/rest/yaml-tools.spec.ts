import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Upstream } from '../config/upstreams.js';
import type { RestToolContext } from './rest-tools.js';
import { buildYamlTool, parseYamlTools, YamlToolSource, type YamlToolConfig } from './yaml-tools.js';

function parse(value: unknown): { tools?: YamlToolConfig[]; problems: string[] } {
  const problems: string[] = [];
  const tools = parseYamlTools(value, 'tools', problems);
  return { tools, problems };
}

describe('parseYamlTools', () => {
  it('fills defaults: query location, string type, read only for GET', () => {
    const { tools, problems } = parse([{ name: 'search', method: 'GET', path: '/search', description: 'Finds items', parameters: [{ name: 'q', required: true }] }]);
    expect(problems).toEqual([]);
    expect(tools).toEqual([{ name: 'search', description: 'Finds items', method: 'GET', path: '/search', readOnly: true, parameters: [{ name: 'q', in: 'query', type: 'string', required: true }] }]);
  });

  it('honours read_only and array items', () => {
    const { tools } = parse([{ name: 'find', method: 'post', path: '/find', read_only: true, parameters: [{ name: 'ids', in: 'body', type: 'array', items: 'integer' }] }]);
    expect(tools![0]).toMatchObject({ method: 'POST', readOnly: true, parameters: [{ name: 'ids', in: 'body', type: 'array', items: 'integer', required: false }] });
  });

  it('reports every problem with its position', () => {
    const { tools, problems } = parse([
      { name: 'bad name', method: 'FETCH', path: 'x' },
      { name: 'p', method: 'GET', path: '/items/{id}', parameters: [{ name: 'other', in: 'path' }, { name: 'q', type: 'date' }, { name: 'Authorization', in: 'header' }] },
      { name: 'dup', method: 'GET', path: '/a', parameters: [{ name: 'x' }, { name: 'x', in: 'body' }] },
    ]);
    expect(tools).toBeUndefined();
    expect(problems).toEqual(
      expect.arrayContaining([
        expect.stringContaining('tools[0].name must match'),
        expect.stringContaining('tools[0].method must be one of'),
        'tools[0].path must start with /',
        expect.stringContaining('tools[1].parameters[1].type must be one of'),
        'tools[1].parameters[2].name: header Authorization is set by the gateway',
        'tools[2].parameters: "x" is defined twice',
      ]),
    );
    expect(parse([{ name: 'p', method: 'GET', path: '/items/{id}', parameters: [{ name: 'other', in: 'path' }] }]).problems).toEqual([
      'tools[0].path: {id} has no path parameter',
      'tools[0].parameters: path parameter "other" is not in the path',
    ]);
  });

  it('rejects an empty list and duplicate tool names', () => {
    expect(parse([]).problems).toEqual(['tools must be a non empty list']);
    const tool = { name: 'a', method: 'GET', path: '/a' };
    expect(parse([tool, tool]).problems).toEqual(['tools: duplicate tool name "a"']);
  });
});

describe('buildYamlTool', () => {
  let server: Server;
  let base: string;
  const seen: { method?: string; url?: string; headers: IncomingMessage['headers']; body: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString();
      });
      req.on('end', () => {
        seen.push({ method: req.method, url: req.url, headers: req.headers, body });
        res.end('{"ok":true}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  });

  afterAll(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const options = { timeoutMs: 2000, maxResponseBytes: 10_000 };
  const config = (): YamlToolConfig =>
    parse([
      {
        name: 'update_item',
        description: 'Updates an item',
        method: 'PATCH',
        path: '/items/{id}',
        parameters: [
          { name: 'id', in: 'path', type: 'integer', description: 'Item id' },
          { name: 'dry_run', in: 'query', type: 'boolean' },
          { name: 'X-Trace', in: 'header' },
          { name: 'title', in: 'body', required: true },
          { name: 'status', in: 'body', enum: ['open', 'done'] },
        ],
      },
    ]).tools![0]!;
  const context = (): RestToolContext => ({
    upstream: { name: 'api', type: 'rest', url: base, auth: { type: 'api_key', header: 'X-Api-Key', mode: 'per_user' } } as Upstream,
    credential: { name: 'X-Api-Key', value: 'k1' },
    signal: new AbortController().signal,
  });

  it('describes the tool with an input schema from the parameters', () => {
    expect(buildYamlTool(config(), options).definition).toEqual({
      name: 'update_item',
      description: 'Updates an item',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'integer', description: 'Item id' },
          dry_run: { type: 'boolean' },
          'X-Trace': { type: 'string' },
          title: { type: 'string' },
          status: { type: 'string', enum: ['open', 'done'] },
        },
        required: ['id', 'title'],
      },
      annotations: { readOnlyHint: false },
    });
  });

  it('sends arguments by location with the body as a JSON object and the API key header', async () => {
    seen.length = 0;
    const result = await buildYamlTool(config(), options).call({ id: 7, dry_run: true, 'X-Trace': 't', title: 'New', unknown: 1 }, context());
    expect(result).toEqual({ content: [{ type: 'text', text: '{"ok":true}' }] });
    expect(seen[0]).toMatchObject({ method: 'PATCH', url: '/v1/items/7?dry_run=true', body: '{"title":"New"}' });
    expect(seen[0]!.headers).toMatchObject({ 'x-api-key': 'k1', 'x-trace': 't', 'content-type': 'application/json' });
  });

  it('sends no body for a tool without body parameters', async () => {
    seen.length = 0;
    const tool = buildYamlTool(parse([{ name: 'list', method: 'GET', path: '/items' }]).tools![0]!, options);
    await tool.call({}, context());
    expect(seen[0]).toMatchObject({ method: 'GET', url: '/v1/items', body: '' });
    expect(seen[0]!.headers['content-type']).toBeUndefined();
  });

  it('is served by YamlToolSource only for upstreams with a tools block', () => {
    const source = new YamlToolSource(options);
    expect(source.tools({ ...context().upstream, tools: [config()] })!.map((t) => t.definition.name)).toEqual(['update_item']);
    expect(source.tools(context().upstream)).toBeUndefined();
  });
});
