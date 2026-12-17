import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import type { Upstream } from '../config/upstreams.js';
import type { CredentialHeader } from '../mcp/upstream-authorization.js';

export const REST_TOOL_SOURCES = Symbol('REST_TOOL_SOURCES');

export interface RestToolContext {
  upstream: Upstream;
  credential: CredentialHeader;
  signal: AbortSignal;
}

export interface RestTool {
  definition: Tool;
  call(args: Record<string, unknown>, context: RestToolContext): Promise<CallToolResult>;
}

/** Supplies tools for a rest upstream (OpenAPI, hand written YAML); undefined when the upstream is not its kind. */
export interface RestToolSource {
  tools(upstream: Upstream): Promise<RestTool[] | undefined> | RestTool[] | undefined;
}

interface Entry {
  updatedAt: number;
  tools: Promise<Map<string, RestTool>>;
}

/** Tools of each rest upstream, built on first use and rebuilt when the upstream's updatedAt changes. */
export class RestToolRegistry {
  private readonly byUpstream = new Map<string, Entry>();

  constructor(private readonly sources: RestToolSource[]) {}

  async tools(upstream: Upstream): Promise<RestTool[]> {
    return [...(await this.load(upstream)).values()];
  }

  async tool(upstream: Upstream, name: string): Promise<RestTool | undefined> {
    return (await this.load(upstream)).get(name);
  }

  private load(upstream: Upstream): Promise<Map<string, RestTool>> {
    const cached = this.byUpstream.get(upstream.name);
    if (cached !== undefined && cached.updatedAt === upstream.updatedAt.getTime()) return cached.tools;
    const tools = this.build(upstream);
    const entry = { updatedAt: upstream.updatedAt.getTime(), tools };
    this.byUpstream.set(upstream.name, entry);
    tools.catch(() => {
      if (this.byUpstream.get(upstream.name) === entry) this.byUpstream.delete(upstream.name);
    });
    return tools;
  }

  private async build(upstream: Upstream): Promise<Map<string, RestTool>> {
    const tools = new Map<string, RestTool>();
    if (upstream.type !== 'rest') return tools;
    for (const source of this.sources) {
      for (const tool of (await source.tools(upstream)) ?? []) {
        if (tools.has(tool.definition.name)) throw new Error(`${upstream.name}: duplicate tool name "${tool.definition.name}"`);
        tools.set(tool.definition.name, tool);
      }
    }
    return tools;
  }
}
