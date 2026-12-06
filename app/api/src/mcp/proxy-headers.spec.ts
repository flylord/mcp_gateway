import { requestHeaders, responseHeaders } from './proxy-headers.js';

describe('requestHeaders', () => {
  it('keeps only MCP headers and replaces Authorization', () => {
    const headers = requestHeaders(
      {
        authorization: 'Bearer gateway-token',
        origin: 'https://chatgpt.com',
        cookie: 'a=b',
        host: 'gw.example.com',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        'mcp-session-id': 's1',
        'mcp-protocol-version': '2025-06-18',
        'last-event-id': '7',
      },
      'Basic dTpw',
    );
    expect(headers).toEqual({
      authorization: 'Basic dTpw',
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-session-id': 's1',
      'mcp-protocol-version': '2025-06-18',
      'last-event-id': '7',
    });
  });

  it('drops the incoming Authorization when no upstream credential is given', () => {
    expect(requestHeaders({ authorization: 'Bearer x' }, undefined)).toEqual({});
  });
});

describe('responseHeaders', () => {
  it('keeps MCP headers and disables proxy buffering for SSE', () => {
    const upstream = new Headers({ 'content-type': 'text/event-stream', 'mcp-session-id': 's1', 'set-cookie': 'x=y', 'content-length': '5' });
    expect(responseHeaders(upstream)).toEqual({ 'content-type': 'text/event-stream', 'mcp-session-id': 's1', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
  });

  it('passes JSON content type through unchanged', () => {
    expect(responseHeaders(new Headers({ 'content-type': 'application/json', 'mcp-protocol-version': '2025-06-18' }))).toEqual({ 'content-type': 'application/json', 'mcp-protocol-version': '2025-06-18' });
  });
});
