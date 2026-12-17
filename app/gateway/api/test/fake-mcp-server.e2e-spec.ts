import { FakeMcpServer, startFakeMcpServer } from './fake-mcp/fake-mcp-server.js';

const ACCEPT = 'application/json, text/event-stream';

function rpc(method: string, id?: number, params: unknown = {}): string {
  return JSON.stringify(id === undefined ? { jsonrpc: '2.0', method, params } : { jsonrpc: '2.0', id, method, params });
}

async function post(server: FakeMcpServer, body: string, headers: Record<string, string> = {}): Promise<Response> {
  return fetch(server.url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: ACCEPT, ...headers },
    body,
  });
}

async function readSseData(response: Response, count: number): Promise<unknown[]> {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  const events: unknown[] = [];
  let buffer = '';
  while (events.length < count) {
    const { value, done } = await reader.read();
    if (done) {
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    let index: number;
    while ((index = buffer.indexOf('\n\n')) >= 0) {
      const chunk = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      const data = chunk.split('\n').find((line) => line.startsWith('data: '));
      if (data) {
        events.push(JSON.parse(data.slice(6)));
      }
    }
  }
  await reader.cancel();
  return events;
}

describe('fake MCP server, stateless', () => {
  let server: FakeMcpServer;

  beforeAll(async () => {
    server = await startFakeMcpServer({ sessions: false });
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => server.reset());

  it('answers initialize without a session id', async () => {
    const response = await post(server, rpc('initialize', 1, { protocolVersion: '2025-06-18' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('mcp-session-id')).toBeNull();
    const body = await response.json();
    expect(body.id).toBe(1);
    expect(body.result.serverInfo.name).toBe('fake-mcp');
  });

  it('lists and calls the echo tool', async () => {
    const list = await (await post(server, rpc('tools/list', 2))).json();
    expect(list.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['echo']);
    const call = await (await post(server, rpc('tools/call', 3, { name: 'echo', arguments: { text: 'hi' } }))).json();
    expect(call.result.content).toEqual([{ type: 'text', text: 'hi' }]);
  });

  it('returns a JSON-RPC error for an unknown tool', async () => {
    const call = await (await post(server, rpc('tools/call', 4, { name: 'nope' }))).json();
    expect(call.error.code).toBe(-32602);
  });

  it('accepts notifications with 202', async () => {
    const response = await post(server, rpc('notifications/initialized'));
    expect(response.status).toBe(202);
  });

  it('records received headers for credential checks', async () => {
    await post(server, rpc('tools/list', 5), { authorization: 'Bearer secret-1' });
    expect(server.requests).toHaveLength(1);
    expect(server.requests[0]).toMatchObject({ method: 'POST', path: '/mcp' });
    expect(server.requests[0]!.headers.authorization).toBe('Bearer secret-1');
    expect(server.requests[0]!.body).toMatchObject({ method: 'tools/list' });
  });

  it('rejects GET and DELETE with 405', async () => {
    expect((await fetch(server.url, { headers: { accept: 'text/event-stream' } })).status).toBe(405);
    expect((await fetch(server.url, { method: 'DELETE' })).status).toBe(405);
  });

  it('answers with SSE when configured', async () => {
    server.options.responseMode = 'sse';
    try {
      const response = await post(server, rpc('tools/list', 6));
      expect(response.headers.get('content-type')).toContain('text/event-stream');
      const [message] = await readSseData(response, 1);
      expect(message).toMatchObject({ id: 6, result: { tools: [{ name: 'echo' }] } });
    } finally {
      server.options.responseMode = 'json';
    }
  });

  it('returns 401 when a required authorization does not match', async () => {
    server.options.requiredAuthorization = 'Bearer right';
    try {
      expect((await post(server, rpc('tools/list', 7), { authorization: 'Bearer wrong' })).status).toBe(401);
      expect((await post(server, rpc('tools/list', 8), { authorization: 'Bearer right' })).status).toBe(200);
    } finally {
      server.options.requiredAuthorization = undefined;
    }
  });
});

describe('fake MCP server, with sessions', () => {
  let server: FakeMcpServer;

  beforeAll(async () => {
    server = await startFakeMcpServer({ sessions: true });
  });

  afterAll(async () => {
    await server.close();
  });

  async function initialize(): Promise<string> {
    const response = await post(server, rpc('initialize', 1));
    const sessionId = response.headers.get('mcp-session-id');
    expect(sessionId).toBeTruthy();
    await response.json();
    return sessionId!;
  }

  it('issues a session id and requires it afterwards', async () => {
    const sessionId = await initialize();
    expect((await post(server, rpc('tools/list', 2))).status).toBe(400);
    expect((await post(server, rpc('tools/list', 2), { 'mcp-session-id': 'unknown' })).status).toBe(404);
    expect((await post(server, rpc('tools/list', 2), { 'mcp-session-id': sessionId })).status).toBe(200);
  });

  it('streams server messages over GET', async () => {
    const sessionId = await initialize();
    const response = await fetch(server.url, {
      headers: { accept: 'text/event-stream', 'mcp-session-id': sessionId },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    const events = readSseData(response, 1);
    await server.waitForStream(sessionId);
    server.notify(sessionId, { jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
    expect(await events).toEqual([{ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }]);
  });

  it('ends a session on DELETE', async () => {
    const sessionId = await initialize();
    const response = await fetch(server.url, { method: 'DELETE', headers: { 'mcp-session-id': sessionId } });
    expect(response.status).toBe(200);
    expect((await post(server, rpc('tools/list', 3), { 'mcp-session-id': sessionId })).status).toBe(404);
  });
});
