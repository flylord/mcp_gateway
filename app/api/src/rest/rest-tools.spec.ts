import type { Upstream } from '../config/upstreams.js';
import { type RestTool, RestToolRegistry, type RestToolSource } from './rest-tools.js';

const at = new Date('2026-12-14T10:00:00Z');
const upstream = (name: string, type: Upstream['type'], updatedAt = at): Upstream => ({ name, type, url: 'https://api.test', auth: { type: 'bearer', mode: 'per_user' }, updatedAt });
const tool = (name: string): RestTool => ({ definition: { name, inputSchema: { type: 'object' } }, call: async () => ({ content: [] }) });
const source = (byUpstream: Record<string, RestTool[]>): RestToolSource => ({ tools: (u) => byUpstream[u.name] });
const names = async (registry: RestToolRegistry, u: Upstream) => (await registry.tools(u)).map((t) => t.definition.name);

describe('RestToolRegistry', () => {
  it('collects the tools of a rest upstream from all sources', async () => {
    const registry = new RestToolRegistry([source({ a: [tool('one')] }), source({ a: [tool('two')], b: [tool('x')] })]);
    expect(await names(registry, upstream('a', 'rest'))).toEqual(['one', 'two']);
    expect(await registry.tools(upstream('b', 'mcp'))).toEqual([]);
    expect((await registry.tool(upstream('a', 'rest'), 'two'))?.definition.name).toBe('two');
    expect(await registry.tool(upstream('a', 'rest'), 'nope')).toBeUndefined();
  });

  it('gives a rest upstream without a source an empty list', async () => {
    expect(await new RestToolRegistry([]).tools(upstream('a', 'rest'))).toEqual([]);
  });

  it('rejects duplicate tool names in one upstream', async () => {
    await expect(new RestToolRegistry([source({ a: [tool('one'), tool('one')] })]).tools(upstream('a', 'rest'))).rejects.toThrow('a: duplicate tool name "one"');
  });

  it('builds once per updatedAt and rebuilds when it changes', async () => {
    let loads = 0;
    let current = [tool('one')];
    const registry = new RestToolRegistry([{ tools: async () => { loads += 1; return current; } }]);
    await registry.tools(upstream('a', 'rest'));
    await registry.tools(upstream('a', 'rest'));
    expect(loads).toBe(1);
    current = [tool('two')];
    expect(await names(registry, upstream('a', 'rest', new Date('2026-12-14T11:00:00Z')))).toEqual(['two']);
    expect(loads).toBe(2);
  });

  it('retries after a failed build', async () => {
    let fail = true;
    const registry = new RestToolRegistry([{ tools: async () => { if (fail) throw new Error('down'); return [tool('one')]; } }]);
    await expect(registry.tools(upstream('a', 'rest'))).rejects.toThrow('down');
    fail = false;
    expect(await names(registry, upstream('a', 'rest'))).toEqual(['one']);
  });
});
