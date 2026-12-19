import { isIP } from 'node:net';
import { Logger } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { ConnectionLogStore } from './connection-log-store.js';
import type { McpRequest } from './mcp/mcp-auth.guard.js';

const logger = new Logger('Connection');
const route = /^\/(?:authorize|login(?:\/password)?|tokens?|\.well-known\/oauth-authorization-server|\.well-known\/oauth-protected-resource(?:\/mcp\/[a-z0-9_-]{1,64})?|mcp\/[a-z0-9_-]{1,64})\/?$/i;
const upstreamPath = /^\/(?:\.well-known\/oauth-protected-resource\/)?mcp\/([a-z0-9_-]{1,64})\/?$/i;
const methods = new Set(['server/discover', 'subscriptions/listen', 'initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'resources/list', 'prompts/list', 'ping']);

function rpc(body: unknown): string {
  if (Array.isArray(body)) return 'batch';
  const method = (body as { method?: unknown } | undefined)?.method;
  return typeof method === 'string' && methods.has(method) ? method : 'other';
}

function toolNames(body: unknown): string | null {
  const messages = Array.isArray(body) ? body : [body];
  const names = messages.flatMap((m): string[] => {
    const msg = m as { method?: unknown; params?: { name?: unknown } } | null;
    if (msg?.method !== 'tools/call') {
      return [];
    }
    const name = msg.params?.name;
    return typeof name === 'string' && /^[\w.\/-]{1,128}$/.test(name) ? [name] : ['?'];
  });
  return names.length > 0 ? names.join(',').slice(0, 128) : null;
}

const redacted = new Set(['authorization', 'cookie', 'proxy-authorization']);
export const maxBodyBytes = 64 * 1024;

export function requestHeaders(req: McpRequest): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) {
      continue;
    }
    out[name] = redacted.has(name) ? '[redacted]' : Array.isArray(value) ? value.join(', ') : value;
  }
  return out;
}

function bodyText(req: McpRequest): string {
  const raw = (req as McpRequest & { rawBody?: Buffer }).rawBody;
  if (raw !== undefined) {
    return raw.toString('utf8');
  }
  const body: unknown = req.body;
  if (body === undefined || body === null) {
    return '';
  }
  if (typeof body === 'object' && !Array.isArray(body) && Object.keys(body).length === 0) {
    return '';
  }
  return JSON.stringify(body);
}

export function requestBody(req: McpRequest): string | null {
  const text = bodyText(req);
  if (text === '') {
    return null;
  }
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length <= maxBodyBytes) {
    return text;
  }
  return bytes.subarray(0, maxBodyBytes).toString('utf8') + '\n[truncated]';
}

// The deployed nginx overwrites X-Real-IP and connects over loopback.
function clientIp(req: McpRequest): string {
  const peer = req.socket.remoteAddress;
  const real = req.headers['x-real-ip'];
  if (peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1') {
    if (typeof real === 'string' && isIP(real)) return real;
  }
  return peer ?? 'unknown';
}

// Register before body parsing so even rejected requests and interrupted streams are visible.
export function createConnectionLog(store?: Pick<ConnectionLogStore, 'record'>) {
  return (req: McpRequest, res: Response, next: NextFunction): void => connectionLog(req, res, next, store);
}

export function connectionLog(req: McpRequest, res: Response, next: NextFunction, store?: Pick<ConnectionLogStore, 'record'>): void {
  const path = req.path;
  if (!route.test(path)) return next();
  const start = performance.now();
  const mcp = /^\/mcp\//i.test(path);
  const prefix = req.method + ' ' + path;
  const address = clientIp(req);
  const ip = 'ip=' + address;
  const createdAt = new Date();
  if (mcp && req.method === 'GET') logger.log(prefix + ' started ' + ip);
  res.once('close', () => {
    const user = req.mcpClaims?.userId ?? res.locals.connectionUser;
    let rpcMethod: string | null = null;
    let tool: string | null = null;
    let protocol: string | null = null;
    const fields = [prefix, res.headersSent ? String(res.statusCode) : 'no_response'];
    if (!res.writableFinished) fields.push('interrupted');
    if (user !== undefined) fields.push('user=' + user);
    if (mcp && req.method === 'POST') {
      rpcMethod = rpc(req.body);
      fields.push('rpc=' + rpcMethod);
      tool = toolNames(req.body);
      if (tool !== null) {
        fields.push('tool=' + tool);
      }
      const version = req.headers['mcp-protocol-version'];
      if (typeof version === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(version)) {
        protocol = version;
        fields.push('protocol=' + version);
      }
      fields.push('methodHeader=' + (req.headers['mcp-method'] ? 'yes' : 'no'));
    }
    if (res.locals.connectionResult) fields.push('result=' + res.locals.connectionResult);
    fields.push(ip);
    const durationMs = Math.round(performance.now() - start);
    fields.push(durationMs + 'ms');
    logger.log(fields.join(' '));
    const upstream = upstreamPath.exec(path)?.[1];
    if (store && upstream && !(res.headersSent && res.statusCode === 404)) {
      const error = res.locals.connectionError;
      void store.record({
        upstream: upstream.toLowerCase(), userId: typeof user === 'number' ? user : null, createdAt, method: req.method, rpc: rpcMethod, tool,
        httpStatus: res.headersSent ? res.statusCode : null, interrupted: !res.writableFinished, result: res.locals.connectionResult ?? null,
        error: typeof error === 'string' ? error : null, protocol, ip: address, durationMs,
        requestHeaders: requestHeaders(req), requestBody: requestBody(req),
      });
    }
  });
  next();
}
