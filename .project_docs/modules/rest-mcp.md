# REST upstreams served as MCP

## Responsibility

For an upstream with `type: rest` the gateway is the MCP server itself on `/mcp/<name>`. Tools come from a tool registry fed by tool sources. No source is registered yet: OpenAPI (PM task 517) and hand written YAML (PM task 518) are planned sources, so a rest upstream currently lists no tools.

## Key files

- `app/api/src/rest/rest-tools.ts`: `RestTool` (MCP `definition` plus `call(args, context)`), `RestToolContext` (`upstream`, `authorization`, `signal`), `RestToolSource` (`tools(upstream)` returns tools or `undefined` when the upstream is not its kind), `REST_TOOL_SOURCES` injection token, `RestToolRegistry` (built once at startup, rejects duplicate tool names per upstream).
- `app/api/src/rest/rest-mcp-server.ts`: `RestMcpServer.handle()` creates one `@modelcontextprotocol/sdk` `Server` and a stateless `StreamableHTTPServerTransport` (`enableJsonResponse`) per request.
- `app/api/src/mcp/mcp.provider.ts`: `REST_TOOL_SOURCES` defaults to `[]`; registry and server providers.
- `app/api/src/mcp/mcp.controller.ts`: branches to `RestMcpServer` after the rate limit and credential steps.

## Behavior

- Same chain as proxied upstreams: `McpAuthGuard` (token, audience, grant), rate limit, credential lookup, missing credential reply linking to `/tokens`, audit row per tool call (`ok` or `http_<status>`).
- POST only, no sessions; GET and DELETE return 405 with `Allow: POST`.
- `tools/list` returns the registry definitions; `tools/call` passes arguments, the upstream and its `Authorization` value to the tool. A thrown error or an unknown tool becomes a tool result with `isError: true`.
- The context `signal` aborts when the client connection closes.
- The My tokens Check button answers "Check is not available for REST upstreams." for rest upstreams.

## Tests

- `app/api/src/rest/rest-tools.spec.ts`
- `app/api/test/mcp-rest.e2e-spec.ts`: stub tool source through `overrideProvider(REST_TOOL_SOURCES)`.
