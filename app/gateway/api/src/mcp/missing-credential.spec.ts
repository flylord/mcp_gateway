import { missingCredentialReply } from './missing-credential.js';

const url = 'https://gw.example.com/tokens';
const reply = (body: unknown) => missingCredentialReply('POST', Buffer.from(JSON.stringify(body)), 'b2b', url);

describe('missingCredentialReply', () => {
  it('answers initialize so the connector can be added before a token exists', () => {
    const r = reply({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'b2b' } } });
    expect((r.body as { result: { instructions: string } }).result.instructions).toContain(url);
  });

  it('lists no tools', () => {
    expect(reply({ jsonrpc: '2.0', id: 'a', method: 'tools/list' }).body).toEqual({ jsonrpc: '2.0', id: 'a', result: { tools: [] } });
  });

  it('answers tools/call with an isError result that links to the tokens page', () => {
    const r = reply({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'echo' } });
    expect(r.body).toEqual({ jsonrpc: '2.0', id: 2, result: { isError: true, content: [{ type: 'text', text: expect.stringContaining(url) }] } });
  });

  it('answers ping, errors other methods and skips notifications in a batch', () => {
    const r = reply([
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 3, method: 'ping' },
      { jsonrpc: '2.0', id: 4, method: 'resources/list' },
    ]);
    expect(r.status).toBe(200);
    const [ping, other] = r.body as Array<Record<string, unknown>>;
    expect(ping).toEqual({ jsonrpc: '2.0', id: 3, result: {} });
    expect(other).toMatchObject({ jsonrpc: '2.0', id: 4, error: { code: -32001 } });
    expect((other!.error as { message: string }).message).toContain(url);
  });

  it('accepts notifications only with 202', () => {
    expect(reply({ jsonrpc: '2.0', method: 'notifications/initialized' })).toEqual({ status: 202 });
  });

  it('refuses GET and DELETE with 405 and a body that is not JSON RPC with 403', () => {
    expect(missingCredentialReply('GET', undefined, 'b2b', url).status).toBe(405);
    expect(missingCredentialReply('DELETE', undefined, 'b2b', url).status).toBe(405);
    const bad = missingCredentialReply('POST', Buffer.from('nope'), 'b2b', url);
    expect(bad.status).toBe(403);
    expect(bad.body).toMatchObject({ error: 'missing_credential' });
  });
});
