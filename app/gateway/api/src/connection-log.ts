import { Logger } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { McpRequest } from './mcp/mcp-auth.guard.js';

const logger = new Logger('Connection');
const route = /^\/(?:authorize|login(?:\/password)?|tokens?|\.well-known\/oauth-authorization-server|\.well-known\/oauth-protected-resource(?:\/mcp\/[a-z0-9_-]{1,64})?|mcp\/[a-z0-9_-]{1,64})\/?$/i;
const methods = new Set(['initialize', 'notifications/initialized', 'tools/list', 'tools/call', 'resources/list', 'prompts/list', 'ping']);

function rpc(body: unknown): string {
  if (Array.isArray(body)) return 'batch';
  const method = (body as { method?: unknown } | undefined)?.method;
  return typeof method === 'string' && methods.has(method) ? method : 'other';
}

// Register before body parsing so even rejected requests and interrupted streams are visible.
export function connectionLog(req: McpRequest, res: Response, next: NextFunction): void {
  const path = req.path;
  if (!route.test(path)) return next();
  const start = performance.now();
  const mcp = /^\/mcp\//i.test(path);
  const prefix = req.method + ' ' + path;
  if (mcp && req.method === 'GET') logger.log(prefix + ' started');
  res.once('close', () => {
    const user = req.mcpClaims?.userId ?? res.locals.connectionUser;
    const fields = [prefix, res.headersSent ? String(res.statusCode) : 'no_response'];
    if (!res.writableFinished) fields.push('interrupted');
    if (user !== undefined) fields.push('user=' + user);
    if (mcp && req.method === 'POST') fields.push('rpc=' + rpc(req.body));
    if (res.locals.connectionResult) fields.push('result=' + res.locals.connectionResult);
    fields.push(Math.round(performance.now() - start) + 'ms');
    logger.log(fields.join(' '));
  });
  next();
}
