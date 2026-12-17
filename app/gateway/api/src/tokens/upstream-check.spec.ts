import { type FakeMcpServer, startFakeMcpServer } from '../../test/fake-mcp/fake-mcp-server.js';
import { checkUpstream } from './upstream-check.js';

describe('checkUpstream', () => {
  const servers: FakeMcpServer[] = [];
  const start = async (options: Parameters<typeof startFakeMcpServer>[0]) => {
    const server = await startFakeMcpServer(options);
    servers.push(server);
    return server;
  };

  afterAll(async () => {
    await Promise.all(servers.map((s) => s.close()));
  });

  it('reports ok when initialize succeeds and sends the credential', async () => {
    const server = await start({ sessions: false, requiredAuthorization: 'Bearer good' });
    expect(await checkUpstream(server.url, { name: 'Authorization', value: 'Bearer good' }, 2000)).toEqual({ ok: true });
    expect(server.requests[0]!.body).toMatchObject({ method: 'initialize' });
  });

  it('ends a session the upstream opened', async () => {
    const server = await start({ sessions: true, responseMode: 'sse' });
    expect(await checkUpstream(server.url, { name: 'Authorization', value: 'Bearer x' }, 2000)).toEqual({ ok: true });
    expect(server.requests.map((r) => r.method)).toEqual(['POST', 'DELETE']);
  });

  it('reports a rejected credential', async () => {
    const server = await start({ sessions: false, requiredAuthorization: 'Bearer good' });
    expect(await checkUpstream(server.url, { name: 'Authorization', value: 'Bearer bad' }, 2000)).toEqual({ ok: false, reason: 'The server rejected the token.' });
  });

  it('reports an unreachable server and a slow one', async () => {
    expect((await checkUpstream('http://127.0.0.1:9/mcp', { name: 'Authorization', value: 'Bearer x' }, 2000)).ok).toBe(false);
    const slow = await start({ sessions: false, headerDelayMs: 500 });
    expect(await checkUpstream(slow.url, { name: 'Authorization', value: 'Bearer x' }, 50)).toEqual({ ok: false, reason: 'The server did not answer in time.' });
  });
});
