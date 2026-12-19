import { EventEmitter } from 'node:events';
import { Logger } from '@nestjs/common';
import type { Response } from 'express';
import type { McpRequest } from './mcp/mcp-auth.guard.js';
import { connectionLog, createConnectionLog, maxBodyBytes, requestBody } from './connection-log.js';
import type { ConnectionEntry } from './connection-log-store.js';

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

function record(path: string, method: string, locals: Record<string, unknown> = {}, headersSent = true, statusCode = 200): ConnectionEntry[] {
  const entries: ConnectionEntry[] = [];
  const spy = (import.meta as ImportMeta & { jest: typeof jest }).jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
  try {
    const req = {
      method, path, socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-real-ip': '192.0.2.1', authorization: 'Bearer SECRET', 'mcp-protocol-version': '2025-06-18' },
      body: { method: 'tools/list', params: { arguments: 'SECRET' } }, mcpClaims: { userId: 7 },
    } as unknown as McpRequest;
    const res = Object.assign(new EventEmitter(), { locals, statusCode, headersSent, writableFinished: true });
    createConnectionLog({ record: async (e) => void entries.push(e) })(req, res as unknown as Response, () => res.emit('close'));
    return entries;
  } finally {
    spy.mockRestore();
  }
}

describe('database rows', () => {
  it('stores MCP requests per upstream with body and headers, credentials redacted', () => {
    const [entry, ...rest] = record('/mcp/PM', 'POST');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ upstream: 'pm', userId: 7, method: 'POST', rpc: 'tools/list', httpStatus: 200, interrupted: false, result: null, error: null, protocol: '2025-06-18', ip: '192.0.2.1' });
    expect(entry!.requestHeaders).toEqual({ 'x-real-ip': '192.0.2.1', authorization: '[redacted]', 'mcp-protocol-version': '2025-06-18' });
    expect(JSON.parse(entry!.requestBody!)).toEqual({ method: 'tools/list', params: { arguments: 'SECRET' } });
    expect(JSON.stringify(entry!.requestHeaders)).not.toContain('SECRET');
  });

  it('cuts a body over the limit', () => {
    const req = { headers: {}, rawBody: Buffer.alloc(maxBodyBytes + 10, 'a') } as unknown as McpRequest;
    expect(requestBody(req)).toBe('a'.repeat(maxBodyBytes) + '\n[truncated]');
  });

  it('stores result, error and a missing response', () => {
    expect(record('/mcp/pm', 'GET', { connectionResult: 'upstream_unavailable', connectionError: 'ECONNREFUSED' }, false)[0])
      .toMatchObject({ rpc: null, httpStatus: null, result: 'upstream_unavailable', error: 'ECONNREFUSED', protocol: null });
  });

  it('stores protected resource discovery for an upstream and nothing for OAuth routes', () => {
    expect(record('/.well-known/oauth-protected-resource/mcp/pm', 'GET')[0]).toMatchObject({ upstream: 'pm', rpc: null });
    for (const path of ['/token', '/authorize', '/login', '/.well-known/oauth-protected-resource', '/health']) expect(record(path, 'POST')).toEqual([]);
  });

  it('stores nothing for an upstream name that does not exist', () => {
    expect(record('/mcp/nope', 'POST', {}, true, 404)).toEqual([]);
    expect(record('/.well-known/oauth-protected-resource/mcp/nope', 'GET', {}, true, 404)).toEqual([]);
  });
});
