export interface MissingCredentialReply {
  status: number;
  body?: unknown;
}

type Id = string | number | null;

interface Message {
  id?: Id;
  method?: unknown;
  params?: { protocolVersion?: unknown };
}

const DEFAULT_PROTOCOL = '2025-06-18';

function notice(upstream: string): string {
  return `No credential is stored for the MCP server "${upstream}". Enter it in the admin app, then try again.`;
}

function answer(message: Message, upstream: string): Record<string, unknown> {
  const base = { jsonrpc: '2.0', id: message.id };
  switch (message.method) {
    case 'initialize': {
      const requested = message.params?.protocolVersion;
      return {
        ...base,
        result: {
          protocolVersion: typeof requested === 'string' ? requested : DEFAULT_PROTOCOL,
          capabilities: { tools: {} },
          serverInfo: { name: upstream, version: '0.0.0' },
          instructions: notice(upstream),
        },
      };
    }
    case 'ping':
      return { ...base, result: {} };
    case 'tools/list':
      return { ...base, result: { tools: [] } };
    case 'tools/call':
      return { ...base, result: { isError: true, content: [{ type: 'text', text: notice(upstream) }] } };
    default:
      return { ...base, error: { code: -32001, message: notice(upstream) } };
  }
}

/** Local MCP answer when no credential is stored for the upstream; nothing is forwarded. */
export function missingCredentialReply(method: string, body: Buffer | undefined, upstream: string): MissingCredentialReply {
  if (method !== 'POST') return { status: 405 };
  let parsed: unknown;
  try {
    parsed = JSON.parse(body?.toString('utf8') ?? '');
  } catch {
    parsed = undefined;
  }
  const list = Array.isArray(parsed) ? parsed : [parsed];
  if (list.length === 0 || !list.every((m) => typeof m === 'object' && m !== null && typeof (m as Message).method === 'string')) {
    return { status: 403, body: { error: 'missing_credential', error_description: notice(upstream) } };
  }
  const answers = (list as Message[]).filter((m) => m.id !== undefined).map((m) => answer(m, upstream));
  if (answers.length === 0) return { status: 202 };
  return { status: 200, body: Array.isArray(parsed) ? answers : answers[0] };
}
