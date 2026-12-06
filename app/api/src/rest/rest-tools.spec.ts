import type { Upstream } from '../config/upstreams.js';
import { type RestTool, RestToolRegistry, type RestToolSource } from './rest-tools.js';

const upstream = (name: string, type: Upstream['type']): Upstream => ({ name, type, url: 'https://api.test', auth: { type: 'bearer', mode: 'per_user' } });
const tool = (name: string): RestTool => ({ definition: { name, inputSchema: { type: 'object' } }, call: async () => ({ content: [] }) });
const source = (byUpstream: Record<string, RestTool[]>): RestToolSource => ({ tools: (u) => byUpstream[u.name] });

describe('RestToolRegistry', () => {
  it('collects the tools of every rest upstream from all sources', () => {
    const registry = new RestToolRegistry([upstream('a', 'rest'), upstream('b', 'mcp')], [source({ a: [tool('one')] }), source({ a: [tool('two')], b: [tool('x')] })]);
    expect(registry.tools('a').map((t) => t.definition.name)).toEqual(['one', 'two']);
    expect(registry.tools('b')).toEqual([]);
    expect(registry.tool('a', 'two')?.definition.name).toBe('two');
    expect(registry.tool('a', 'nope')).toBeUndefined();
  });

  it('gives a rest upstream without a source an empty list', () => {
    expect(new RestToolRegistry([upstream('a', 'rest')], []).tools('a')).toEqual([]);
  });

  it('rejects duplicate tool names in one upstream', () => {
    expect(() => new RestToolRegistry([upstream('a', 'rest')], [source({ a: [tool('one'), tool('one')] })])).toThrow('a: duplicate tool name "one"');
  });
});
