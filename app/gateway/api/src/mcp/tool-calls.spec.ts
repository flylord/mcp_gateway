import { toolCalls } from './tool-calls.js';

const buf = (value: unknown) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value));

describe('toolCalls', () => {
  it('returns the tool name of a single tools/call', () => {
    expect(toolCalls(buf({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'echo', arguments: { secret: 'x' } } }))).toEqual([{ tool: 'echo' }]);
  });

  it('returns every tools/call of a batch and skips other messages', () => {
    const batch = [
      { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'a' } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'b' } },
    ];
    expect(toolCalls(buf(batch))).toEqual([{ tool: 'a' }, { tool: 'b' }]);
  });

  it('counts a tools/call without a usable name as unknown', () => {
    expect(toolCalls(buf({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 5 } }))).toEqual([{ tool: undefined }]);
    expect(toolCalls(buf({ jsonrpc: '2.0', id: 1, method: 'tools/call' }))).toEqual([{ tool: undefined }]);
  });

  it('returns nothing for other methods, invalid JSON or no body', () => {
    expect(toolCalls(buf({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))).toEqual([]);
    expect(toolCalls(buf('{not json'))).toEqual([]);
    expect(toolCalls(buf('null'))).toEqual([]);
    expect(toolCalls(buf([null, 1, 'x']))).toEqual([]);
    expect(toolCalls(undefined)).toEqual([]);
  });
});
