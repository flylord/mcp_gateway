import type { IncomingHttpHeaders } from 'node:http';
import type { CredentialHeader } from './upstream-authorization.js';

const FORWARDED_REQUEST = ['content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version', 'mcp-method', 'mcp-name', 'last-event-id'] as const;
const FORWARDED_RESPONSE = ['content-type', 'mcp-session-id', 'mcp-protocol-version'] as const;

/** Headers sent upstream: the MCP allowlist plus the upstream credential, never the incoming token or Origin. */
export function requestHeaders(incoming: IncomingHttpHeaders, credential: CredentialHeader | undefined): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of FORWARDED_REQUEST) {
    const value = incoming[name];
    if (typeof value === 'string') headers[name] = value;
  }
  if (credential !== undefined) headers[credential.name.toLowerCase()] = credential.value;
  return headers;
}

/** Headers relayed to the client from the upstream response. */
export function responseHeaders(upstream: Headers): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of FORWARDED_RESPONSE) {
    const value = upstream.get(name);
    if (value !== null) headers[name] = value;
  }
  if (headers['content-type']?.startsWith('text/event-stream')) {
    headers['cache-control'] = 'no-cache';
    headers['x-accel-buffering'] = 'no';
  }
  return headers;
}
