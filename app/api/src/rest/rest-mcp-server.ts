import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, type CallToolResult, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import type { Request, Response } from 'express';
import type { Upstream } from '../config/upstreams.js';
import type { CredentialHeader } from '../mcp/upstream-authorization.js';
import type { RestToolRegistry } from './rest-tools.js';

function toolError(text: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

/** Stateless Streamable HTTP MCP server for a rest upstream, one SDK server and transport per request. */
export class RestMcpServer {
  constructor(private readonly registry: RestToolRegistry) {}

  async handle(upstream: Upstream, credential: CredentialHeader, req: Request, res: Response): Promise<{ status: number }> {
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      res.status(405).end();
      return { status: 405 };
    }
    const abort = new AbortController();
    const server = new Server({ name: upstream.name, version: '0.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: (await this.registry.tools(upstream)).map((t) => t.definition) }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
      const tool = await this.registry.tool(upstream, request.params.name);
      if (tool === undefined) return toolError(`Unknown tool "${request.params.name}"`);
      try {
        return await tool.call(request.params.arguments ?? {}, { upstream, credential, signal: abort.signal });
      } catch (error) {
        return toolError(error instanceof Error ? error.message : String(error));
      }
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      abort.abort();
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    return { status: res.statusCode };
  }
}
