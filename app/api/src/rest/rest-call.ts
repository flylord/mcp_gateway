import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import type { RestToolContext } from './rest-tools.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD' | 'OPTIONS';

/** One REST call, path relative to the upstream base URL with {name} placeholders. */
export interface RestRequest {
  method: HttpMethod;
  path: string;
  pathParams?: Record<string, unknown>;
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  body?: unknown;
}

export interface RestCallOptions {
  timeoutMs: number;
  maxResponseBytes: number;
}

export const DEFAULT_MAX_RESPONSE_BYTES = 100_000;
const ERROR_TEXT_LIMIT = 500;

function textResult(value: string, isError = false): CallToolResult {
  return { ...(isError && { isError: true }), content: [{ type: 'text', text: value }] };
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function scalar(value: unknown): string {
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value);
  }
  return String(value);
}

/** Joins the base URL and path, filling {name} placeholders and appending query parameters. */
export function buildUrl(baseUrl: string, request: Pick<RestRequest, 'path' | 'pathParams' | 'query'>): URL {
  const path = request.path.replace(/\{([^}]+)\}/g, (_: string, name: string): string => {
    const value = request.pathParams?.[name];
    if (value === undefined || value === null) {
      throw new Error(`Missing path parameter "${name}"`);
    }
    return encodeURIComponent(scalar(value));
  });
  const url = new URL(baseUrl.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, ''));
  for (const [key, value] of Object.entries(request.query ?? {})) {
    if (value === undefined || value === null) {
      continue;
    }
    for (const item of Array.isArray(value) ? value : [value]) {
      url.searchParams.append(key, scalar(item));
    }
  }
  return url;
}

async function readCapped(response: Response, max: number): Promise<{ body: string; truncated: boolean }> {
  if (response.body === null) {
    return { body: '', truncated: false };
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    chunks.push(value);
    size += value.byteLength;
    if (size > max) {
      truncated = true;
      await reader.cancel();
      break;
    }
  }
  const body = new TextDecoder().decode(Buffer.concat(chunks).subarray(0, max));
  return { body: truncated ? body.replace(/�$/, '') : body, truncated };
}

function requestHeaders(request: RestRequest, credential: RestToolContext['credential']): Headers {
  const headers = new Headers({ Accept: 'application/json' });
  for (const [key, value] of Object.entries(request.headers ?? {})) {
    if (value !== undefined && value !== null) {
      headers.set(key, scalar(value));
    }
  }
  if (credential.value !== '') {
    headers.set(credential.name, credential.value);
  }
  if (request.body !== undefined) {
    headers.set('Content-Type', 'application/json');
  }
  return headers;
}

/** Calls the REST API of the context upstream and maps the outcome to an MCP tool result; never throws. */
export async function executeRestCall(request: RestRequest, context: RestToolContext, options: RestCallOptions): Promise<CallToolResult> {
  let url: URL;
  try {
    url = buildUrl(context.upstream.url, request);
  } catch (error) {
    return textResult(errorMessage(error), true);
  }

  const timeout = AbortSignal.timeout(options.timeoutMs);
  let response: Response;
  let result: { body: string; truncated: boolean };
  try {
    response = await fetch(url, {
      method: request.method,
      headers: requestHeaders(request, context.credential),
      body: request.body === undefined ? undefined : JSON.stringify(request.body),
      redirect: 'manual',
      signal: AbortSignal.any([context.signal, timeout]),
    });
    result = await readCapped(response, options.maxResponseBytes);
  } catch (error) {
    if (timeout.aborted) {
      return textResult(`${context.upstream.name}: no response within ${options.timeoutMs} ms`, true);
    }
    if (context.signal.aborted) {
      return textResult('Request cancelled', true);
    }
    return textResult(`${context.upstream.name}: request failed: ${errorMessage(error)}`, true);
  }

  if (response.status < 200 || response.status >= 300) {
    const detail = result.body.trim().slice(0, ERROR_TEXT_LIMIT);
    const status = response.statusText ? `${response.status} ${response.statusText}` : String(response.status);
    return textResult(detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}`, true);
  }
  if (result.body === '') {
    return textResult(`HTTP ${response.status}, empty response`);
  }
  if (result.truncated) {
    return textResult(`${result.body}\n[response truncated at ${options.maxResponseBytes} bytes]`);
  }
  return textResult(result.body);
}
