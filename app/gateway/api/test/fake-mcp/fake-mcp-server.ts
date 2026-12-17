import { randomUUID } from 'node:crypto';
import { createServer, IncomingHttpHeaders, IncomingMessage, Server, ServerResponse } from 'node:http';
import { AddressInfo } from 'node:net';

export interface FakeMcpOptions {
  sessions: boolean;
  responseMode?: 'json' | 'sse';
  requiredAuthorization?: string;
  headerDelayMs?: number;
  rejectOrigin?: boolean;
  requiredHost?: boolean;
}

export interface RecordedRequest {
  method: string;
  path: string;
  headers: IncomingHttpHeaders;
  body: unknown;
}

export interface FakeMcpServer {
  url: string;
  options: FakeMcpOptions;
  requests: RecordedRequest[];
  reset(): void;
  notify(sessionId: string, message: unknown): void;
  waitForStream(sessionId: string): Promise<void>;
  close(): Promise<void>;
}

interface JsonRpcMessage {
  jsonrpc: string;
  id?: string | number;
  method?: string;
  params?: { name?: string; arguments?: { text?: string } };
}

const ECHO_TOOL = {
  name: 'echo',
  description: 'Returns the given text',
  inputSchema: { type: 'object', properties: { text: { type: 'string' } } },
};

function sendStatus(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message } }));
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function handleRpc(message: JsonRpcMessage): unknown {
  switch (message.method) {
    case 'initialize':
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: {
          protocolVersion: '2025-06-18',
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: 'fake-mcp', version: '1.0.0' },
        },
      };
    case 'tools/list':
      return { jsonrpc: '2.0', id: message.id, result: { tools: [ECHO_TOOL] } };
    case 'tools/call':
      if (message.params?.name !== 'echo') {
        return { jsonrpc: '2.0', id: message.id, error: { code: -32602, message: 'Unknown tool' } };
      }
      return {
        jsonrpc: '2.0',
        id: message.id,
        result: { content: [{ type: 'text', text: message.params.arguments?.text ?? '' }] },
      };
    default:
      return { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Method not found' } };
  }
}

/** Starts a Streamable HTTP MCP test upstream on a random localhost port, served at `/mcp`. */
export async function startFakeMcpServer(initial: FakeMcpOptions): Promise<FakeMcpServer> {
  const options: FakeMcpOptions = { responseMode: 'json', ...initial };
  const requests: RecordedRequest[] = [];
  const sessions = new Set<string>();
  const streams = new Map<string, ServerResponse>();
  const streamWaiters = new Map<string, () => void>();
  const delays = new Set<NodeJS.Timeout>();
  let port = 0;

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const raw = await readBody(req);
    let body: unknown = undefined;
    if (raw !== '') {
      try {
        body = JSON.parse(raw);
      } catch (err) {
        if (err instanceof SyntaxError) {
          sendStatus(res, 400, 'Invalid JSON');
          return;
        }
        throw err;
      }
    }
    requests.push({ method: req.method ?? '', path: req.url ?? '', headers: req.headers, body });
    if (options.headerDelayMs !== undefined) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          delays.delete(timer);
          resolve();
        }, options.headerDelayMs);
        delays.add(timer);
      });
    }

    if (req.url !== '/mcp') {
      sendStatus(res, 404, 'Not found');
      return;
    }
    if (options.rejectOrigin && req.headers.origin !== undefined) {
      sendStatus(res, 403, 'Requests from other sites are not accepted');
      return;
    }
    if (options.requiredHost && req.headers.host !== `127.0.0.1:${port}`) {
      sendStatus(res, 404, 'Unknown host');
      return;
    }
    if (options.requiredAuthorization !== undefined && req.headers.authorization !== options.requiredAuthorization) {
      sendStatus(res, 401, 'Unauthorized');
      return;
    }

    const message = body as JsonRpcMessage | undefined;
    const isInitialize = req.method === 'POST' && message?.method === 'initialize';
    const sessionHeader = req.headers['mcp-session-id'];
    const sessionId = typeof sessionHeader === 'string' ? sessionHeader : undefined;

    if (!options.sessions && req.method !== 'POST') {
      sendStatus(res, 405, 'Method not allowed');
      return;
    }
    if (options.sessions && !isInitialize) {
      if (sessionId === undefined) {
        sendStatus(res, 400, 'Missing Mcp-Session-Id');
        return;
      }
      if (!sessions.has(sessionId)) {
        sendStatus(res, 404, 'Unknown session');
        return;
      }
    }

    if (req.method === 'DELETE') {
      sessions.delete(sessionId!);
      streams.get(sessionId!)?.end();
      streams.delete(sessionId!);
      res.writeHead(200).end();
      return;
    }
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.flushHeaders();
      streams.set(sessionId!, res);
      res.on('close', () => streams.delete(sessionId!));
      streamWaiters.get(sessionId!)?.();
      streamWaiters.delete(sessionId!);
      return;
    }
    if (req.method !== 'POST') {
      sendStatus(res, 405, 'Method not allowed');
      return;
    }
    if (message === undefined || message.method === undefined) {
      sendStatus(res, 400, 'Invalid JSON-RPC message');
      return;
    }
    if (message.id === undefined) {
      res.writeHead(202).end();
      return;
    }

    const headers: Record<string, string> = {};
    if (options.sessions && isInitialize) {
      const newId = randomUUID();
      sessions.add(newId);
      headers['mcp-session-id'] = newId;
    }
    const reply = JSON.stringify(handleRpc(message));
    if (options.responseMode === 'sse') {
      res.writeHead(200, { ...headers, 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      res.end(`event: message\ndata: ${reply}\n\n`);
      return;
    }
    res.writeHead(200, { ...headers, 'content-type': 'application/json' });
    res.end(reply);
  }

  const server: Server = createServer((req, res) => {
    handle(req, res).catch((err: unknown) => {
      const text = err instanceof Error ? err.message : String(err);
      if (!res.headersSent) {
        sendStatus(res, 500, text);
      } else {
        res.end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${port}/mcp`,
    options,
    requests,
    reset(): void {
      requests.length = 0;
    },
    notify(sessionId: string, message: unknown): void {
      const stream = streams.get(sessionId);
      if (stream === undefined) {
        throw new Error(`No open stream for session ${sessionId}`);
      }
      stream.write(`event: message\ndata: ${JSON.stringify(message)}\n\n`);
    },
    waitForStream(sessionId: string): Promise<void> {
      if (streams.has(sessionId)) {
        return Promise.resolve();
      }
      return new Promise((resolve) => streamWaiters.set(sessionId, resolve));
    },
    async close(): Promise<void> {
      for (const timer of delays) clearTimeout(timer);
      for (const stream of streams.values()) {
        stream.end();
      }
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
    },
  };
}
