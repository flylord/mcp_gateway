# REST upstreams served as MCP

## Responsibility

For an upstream with `type: rest` the gateway is the MCP server itself on `/mcp/<name>`. Tools come from a tool registry fed by tool sources. The OpenAPI source is registered; a hand written YAML source (PM task 518) is planned and should reuse `executeRestCall`. A rest upstream without an `openapi` block lists no tools.

## Key files

- `app/api/src/rest/rest-tools.ts`: `RestTool` (MCP `definition` plus `call(args, context)`), `RestToolContext` (`upstream`, `authorization`, `signal`), `RestToolSource` (`tools(upstream)` returns tools or `undefined` when the upstream is not its kind), `REST_TOOL_SOURCES` injection token, `RestToolRegistry` (built once at startup, rejects duplicate tool names per upstream).
- `app/api/src/rest/openapi-tools.ts`: `loadOpenApiSpec()` (file or http(s) URL, JSON or YAML, OpenAPI 3.0 and 3.1 only), `buildOpenApiTools()`, `OpenApiToolSource.load()` (reads every spec once at startup; a failure stops startup).
- `app/api/src/rest/rest-call.ts`: shared executor `executeRestCall(request, context, options)` and `buildUrl()`; `DEFAULT_MAX_RESPONSE_BYTES` is 100000.
- `app/api/src/rest/rest-mcp-server.ts`: `RestMcpServer.handle()` creates one `@modelcontextprotocol/sdk` `Server` and a stateless `StreamableHTTPServerTransport` (`enableJsonResponse`) per request.
- `app/api/src/mcp/mcp.provider.ts`: `REST_TOOL_SOURCES` is an async factory returning `[OpenApiToolSource]` (timeout `UPSTREAM_TIMEOUT_MS`); registry and server providers.
- `app/api/src/mcp/mcp.controller.ts`: branches to `RestMcpServer` after the rate limit and credential steps.

## Behavior

- Same chain as proxied upstreams: `McpAuthGuard` (token, audience, grant), rate limit, credential lookup, missing credential reply linking to `/tokens`, audit row per tool call (`ok` or `http_<status>`).
- POST only, no sessions; GET and DELETE return 405 with `Allow: POST`.
- `tools/list` returns the registry definitions; `tools/call` passes arguments, the upstream and its `Authorization` value to the tool. A thrown error or an unknown tool becomes a tool result with `isError: true`.
- The context `signal` aborts when the client connection closes.
- The My tokens Check button answers "Check is not available for REST upstreams." for rest upstreams.

## OpenAPI tools

- Only operationIds listed in `openapi.operations` become tools; a listed id missing from the spec or present twice stops startup.
- Tool name: operationId with characters outside `[A-Za-z0-9_-]` replaced by `_`, at most 64 characters. Description: `openapi.descriptions[id]`, else summary and description.
- Input schema: one property per path, query and header parameter (path level and operation level merged), plus `body` for a JSON request body. Cookie parameters and `Authorization`, `Accept`, `Content-Type` headers are skipped. Path parameters are required. Local `$ref` only, inlined; a cycle becomes `{}`. OpenAPI 3.0 `nullable` becomes a type list.
- `annotations.readOnlyHint` is true for GET only. Arguments not in the schema are ignored on call.

## REST call execution (`executeRestCall`)

- URL: upstream `url` plus the path with `{name}` filled (URL encoded); query arrays repeat the key; objects are sent as JSON text.
- Headers: `Accept: application/json`, the context `Authorization` value, `Content-Type: application/json` when a body is present. Redirects are not followed.
- Timeout `timeoutMs` combined with the client abort signal. Body read up to `maxResponseBytes`, then cut with a `[response truncated at N bytes]` line.
- Results never throw: 2xx returns the body as text (empty body gives `HTTP <status>, empty response`); other status gives `isError` with `HTTP <status> <text>: ` and at most 500 characters of the body; timeout, cancel, network failure and a missing path parameter give `isError` text.

## Tests

- `app/api/src/rest/rest-tools.spec.ts`
- `app/api/src/rest/rest-call.spec.ts`, `app/api/src/rest/openapi-tools.spec.ts`: local `node:http` fake REST server; fixture spec `app/api/test/fixtures/openapi-pets.yaml`.
- `app/api/test/mcp-rest.e2e-spec.ts`: stub tool source through `overrideProvider(REST_TOOL_SOURCES)`.
