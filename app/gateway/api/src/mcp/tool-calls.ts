export interface ToolCall {
  tool: string | undefined;
}

function isToolCall(message: unknown): message is { params?: { name?: unknown } } {
  return typeof message === 'object' && message !== null && (message as { method?: unknown }).method === 'tools/call';
}

/** Lists the JSON RPC tools/call messages of a request body, single or batch, reading only the tool name. */
export function toolCalls(body: Buffer | undefined): ToolCall[] {
  if (body === undefined) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(body.toString('utf8'));
  } catch {
    return [];
  }
  const messages = Array.isArray(parsed) ? parsed : [parsed];
  return messages.filter(isToolCall).map((m) => {
    const name = typeof m.params === 'object' && m.params !== null ? m.params.name : undefined;
    return { tool: typeof name === 'string' ? name : undefined };
  });
}
