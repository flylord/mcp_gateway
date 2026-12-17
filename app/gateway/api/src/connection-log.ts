import { isIP } from 'node:net';
import { Logger } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { McpRequest } from './mcp/mcp-auth.guard.js';

const logger = new Logger('Connection');
const route = /^\/(?:authorize|login(?:\/password)?|tokens?|\.well-known\/oauth-authorization-server|\.well-known\/oauth-protected-resource(?:\/mcp\/[a-z0-9_-]{1,64})?|mcp\/[a-z0-9_-]{1,64})\/?$/i;
const methods = new Set(['server/discover', 'subscriptions/listen', 'initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'resources/list', 'prompts/list', 'ping']);

function rpc(body: unknown): string {
  if (Array.isArray(body)) return 'batch';
  const method = (body as { method?: unknown } | undefined)?.method;
  return typeof method === 'string' && methods.has(method) ? method : 'other';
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
export function connectionLog(req: McpRequest, res: Response, next: NextFunction): void {
  const path = req.path;
  if (!route.test(path)) return next();
  const start = performance.now();
  const mcp = /^\/mcp\//i.test(path);
  const prefix = req.method + ' ' + path;
  const ip = 'ip=' + clientIp(req);
  if (mcp && req.method === 'GET') logger.log(prefix + ' started ' + ip);
  res.once('close', () => {
    const user = req.mcpClaims?.userId ?? res.locals.connectionUser;
    const fields = [prefix, res.headersSent ? String(res.statusCode) : 'no_response'];
    if (!res.writableFinished) fields.push('interrupted');
    if (user !== undefined) fields.push('user=' + user);
    if (mcp && req.method === 'POST') {
      fields.push('rpc=' + rpc(req.body));
      const version = req.headers['mcp-protocol-version'];
      if (typeof version === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(version)) fields.push('protocol=' + version);
      fields.push('methodHeader=' + (req.headers['mcp-method'] ? 'yes' : 'no'));
    }
    if (res.locals.connectionResult) fields.push('result=' + res.locals.connectionResult);
    fields.push(ip);
    fields.push(Math.round(performance.now() - start) + 'ms');
    logger.log(fields.join(' '));
  });
  next();
}
