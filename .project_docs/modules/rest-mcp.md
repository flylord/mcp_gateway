# REST upstreams served as MCP

## Responsibility

For an upstream with `type: rest` the gateway is the MCP server itself on `/mcp/<name>`. Tools come from a tool registry fed by tool sources. Two sources are registered: OpenAPI and hand written YAML, both executing through `executeRestCall`. A rest upstream without `openapi` or `tools` lists no tools.

## Key files

- `app/gateway/api/src/rest/rest-tools.ts`: `RestTool` (MCP `definition` plus `call(args, context)`), `RestToolContext` (`upstream`, `credential` header, `signal`), `RestToolSource` (`tools(upstream)` returns tools or `undefined` when the upstream is not its kind), `REST_TOOL_SOURCES` injection token, `RestToolRegistry` (builds the tools of an upstream on first use and caches them per upstream name and `updated_at`, so an edited row is rebuilt; a failed build is not cached; rejects duplicate tool names per upstream).
- `app/gateway/api/src/rest/openapi-tools.ts`: `loadOpenApiSpec()` (fetches an http(s) URL, JSON or YAML), `checkOpenApiDocument()` (OpenAPI 3.0 and 3.1 only, also for an inline spec), `buildOpenApiTools()`, `OpenApiToolSource` (fetches a spec URL when the registry builds the upstream).
- `app/gateway/api/src/rest/yaml-tools.ts`: `parseYamlTools()` (called from `parseRestConfig()` in `app/gateway/api/src/config/upstreams.ts`), `buildYamlTool()`, `YamlToolSource`.
- `app/gateway/api/src/rest/rest-call.ts`: shared executor `executeRestCall(request, context, options)` and `buildUrl()`; `DEFAULT_MAX_RESPONSE_BYTES` is 100000.
- `app/gateway/api/src/rest/rest-mcp-server.ts`: `RestMcpServer.handle()` creates one `@modelcontextprotocol/sdk` `Server` and a stateless `StreamableHTTPServerTransport` (`enableJsonResponse`) per request.
- `app/gateway/api/src/mcp/mcp.provider.ts`: `REST_TOOL_SOURCES` is an async factory returning `[OpenApiToolSource, YamlToolSource]` (timeout `UPSTREAM_TIMEOUT_MS`); registry and server providers.
- `app/gateway/api/src/mcp/mcp.controller.ts`: branches to `RestMcpServer` after the rate limit and credential steps.

## Behavior

- Same chain as proxied upstreams: `McpAuthGuard` (token, audience, grant), rate limit, credential lookup, missing credential reply linking to `/tokens`, audit row per tool call (`ok` or `http_<status>`).
- POST only, no sessions; GET and DELETE return 405 with `Allow: POST`.
- `tools/list` returns the registry definitions; `tools/call` passes arguments, the upstream and its credential header to the tool. A thrown error or an unknown tool becomes a tool result with `isError: true`.
- The context `signal` aborts when the client connection closes.
- The My tokens Check button answers "Check is not available for REST upstreams." for rest upstreams.

## OpenAPI tools

- Only operationIds listed in `openapi.operations` become tools; a listed id missing from the spec or present twice fails the tool build for that upstream.
- Tool name: operationId with characters outside `[A-Za-z0-9_-]` replaced by `_`, at most 64 characters. Description: `openapi.descriptions[id]`, else summary and description.
- Input schema: one property per path, query and header parameter (path level and operation level merged), plus `body` for a JSON request body. Cookie parameters and `Authorization`, `Accept`, `Content-Type` headers are skipped. Path parameters are required. Local `$ref` only, inlined; a cycle becomes `{}`. OpenAPI 3.0 `nullable` becomes a type list.
- `annotations.readOnlyHint` is true for GET only. Arguments not in the schema are ignored on call.

## Hand written YAML tools

- `tools` list per rest upstream; each tool has `name` (`[A-Za-z0-9_-]`, at most 64), optional `description`, `method` (case insensitive), `path` starting with `/`, optional `read_only` (default true for GET only), `parameters`.
- Parameter: `name`, `in` (`path`, `query` default, `header`, `body`), `type` (`string` default, `integer`, `number`, `boolean`, `array`, `object`), `required` (path parameters always), optional `description`, `items` (array only), `enum`.
- Row validation rejects: duplicate tool or parameter names, a `{placeholder}` without a path parameter and the reverse, headers `Authorization`, `Accept`, `Content-Type`.
- Body parameters form one JSON object body; a tool without body parameters sends no body. Arguments not declared are ignored. Tool names must not clash with OpenAPI tools of the same upstream (registry check).

## REST call execution (`executeRestCall`)

- URL: upstream `url` plus the path with `{name}` filled (URL encoded); query arrays repeat the key; objects are sent as JSON text.
- Headers: `Accept: application/json`, the context credential header (`Authorization` or the `api_key` header), `Content-Type: application/json` when a body is present. Redirects are not followed.
- Timeout `timeoutMs` combined with the client abort signal. Body read up to `maxResponseBytes`, then cut with a `[response truncated at N bytes]` line.
- Results never throw: 2xx returns the body as text (empty body gives `HTTP <status>, empty response`); other status gives `isError` with `HTTP <status> <text>: ` and at most 500 characters of the body; timeout, cancel, network failure and a missing path parameter give `isError` text.

## Tests

- `app/gateway/api/src/rest/rest-tools.spec.ts`
- `app/gateway/api/src/rest/rest-call.spec.ts`, `app/gateway/api/src/rest/openapi-tools.spec.ts`: local `node:http` fake REST server; fixture spec `app/gateway/api/test/fixtures/openapi-pets.yaml`.
- `app/gateway/api/test/mcp-rest.e2e-spec.ts`: stub tool source through `overrideProvider(REST_TOOL_SOURCES)`.
- `app/gateway/api/src/rest/yaml-tools.spec.ts`; `app/gateway/api/test/mcp-rest-yaml.e2e-spec.ts`: real YAML source, per user `api_key`, local fake REST server.
