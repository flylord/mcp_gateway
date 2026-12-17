import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { McpRequest } from './mcp/mcp-auth.guard.js';
import { connectionLog } from './connection-log.js';

function simulate(path: string, method: string, rpc: string, finished = true, peer = '127.0.0.1', real = '192.0.2.1'): string[] {
  const lines: string[] = [];
  const spy = (import.meta as ImportMeta & { jest: typeof jest }).jest.spyOn(Logger.prototype, 'log').mockImplementation(message => { lines.push(String(message)); });
  try {
    const req = {
      method, path, socket: { remoteAddress: peer }, originalUrl: path + '?state=SECRET', headers: { 'x-real-ip': real, authorization: 'Bearer SECRET' },
      body: { method: rpc, params: { arguments: 'SECRET' }, password: 'SECRET', code: 'SECRET' },
      mcpClaims: { userId: 7 },
    } as unknown as McpRequest;
    const res = Object.assign(new EventEmitter(), {
      locals: {}, statusCode: 200, headersSent: true, writableFinished: finished,
    });
    connectionLog(req, res as unknown as Response, () => res.emit('close'));
    return lines;
  } finally {
    spy.mockRestore();
  }
}

it('logs known RPC methods and user IDs without request data', () => {
  expect(simulate('/mcp/pm', 'POST', 'tools/list')).toEqual([expect.stringMatching(/^POST \/mcp\/pm 200 user=7 rpc=tools\/list methodHeader=no ip=192\.0\.2\.1 \d+ms$/)]);
  expect(simulate('/mcp/pm', 'POST', 'server/discover')[0]).toContain('rpc=server/discover');
  for (const path of ['/authorize', '/login', '/token', '/mcp/pm']) {
    const lines = simulate(path, 'POST', 'SECRET');
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('SECRET');
  }
  expect(simulate('/health', 'GET', '')).toEqual([]);
});

it('reports open and interrupted streams', () => {
  expect(simulate('/mcp/pm', 'GET', '', false)).toEqual(['GET /mcp/pm started ip=192.0.2.1', expect.stringContaining('200 interrupted')]);
});

it('accepts a valid real IP only from the local proxy', () => {
  expect(simulate('/token', 'POST', '', true, '::1', '2001:db8::1')[0]).toContain('ip=2001:db8::1 ');
  expect(simulate('/token', 'POST', '', true, '192.0.2.2')[0]).toContain('ip=192.0.2.2 ');
  expect(simulate('/token', 'POST', '', true, '127.0.0.1', 'bad\nvalue')[0]).toContain('ip=127.0.0.1 ');
});
