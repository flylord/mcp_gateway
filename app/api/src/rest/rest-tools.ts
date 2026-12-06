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
  tools(upstream: Upstream): RestTool[] | undefined;
}

/** Tools of every rest upstream, built once at startup from the configured sources. */
export class RestToolRegistry {
  private readonly byUpstream = new Map<string, Map<string, RestTool>>();

  constructor(upstreams: Upstream[], sources: RestToolSource[]) {
    for (const upstream of upstreams.filter((u) => u.type === 'rest')) {
      const tools = new Map<string, RestTool>();
      for (const tool of sources.flatMap((s) => s.tools(upstream) ?? [])) {
        if (tools.has(tool.definition.name)) throw new Error(`${upstream.name}: duplicate tool name "${tool.definition.name}"`);
        tools.set(tool.definition.name, tool);
      }
      this.byUpstream.set(upstream.name, tools);
    }
  }

  tools(upstream: string): RestTool[] {
    return [...(this.byUpstream.get(upstream)?.values() ?? [])];
  }

  tool(upstream: string, name: string): RestTool | undefined {
    return this.byUpstream.get(upstream)?.get(name);
  }
}
