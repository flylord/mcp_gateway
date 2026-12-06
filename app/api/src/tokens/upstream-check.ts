import type { CredentialHeader } from '../mcp/upstream-authorization.js';

export type CheckResult = { ok: true } | { ok: false; reason: string };

const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-gateway-check', version: '1.0.0' } },
};

/** Sends one initialize to the upstream with the given credential header and reports whether it was accepted. */
export async function checkUpstream(url: string, credential: CredentialHeader, timeoutMs: number): Promise<CheckResult> {
  const signal = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { [credential.name]: credential.value, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify(INITIALIZE),
      redirect: 'manual',
      signal,
    });
  } catch {
    return { ok: false, reason: signal.aborted ? 'The server did not answer in time.' : 'The server is not reachable.' };
  }
  const text = await response.text().catch(() => '');
  const sessionId = response.headers.get('mcp-session-id');
  if (sessionId !== null) {
    await fetch(url, { method: 'DELETE', headers: { [credential.name]: credential.value, 'mcp-session-id': sessionId }, signal: AbortSignal.timeout(timeoutMs) })
      .then((r) => r.body?.cancel())
      .catch(() => undefined);
  }
  if (response.status === 401 || response.status === 403) return { ok: false, reason: 'The server rejected the token.' };
  if (!response.ok) return { ok: false, reason: `The server answered with HTTP ${response.status}.` };
  if (!text.includes('"result"')) return { ok: false, reason: 'The server did not accept the initialize request.' };
  return { ok: true };
}
