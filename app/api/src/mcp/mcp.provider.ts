import type { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { AccessTokenVerifier } from '../oauth/access-tokens.js';
import { UPSTREAM_GRANTS, type UpstreamGrants } from '../oauth/authorize.js';
import { AuditLog } from './audit-log.js';
import { McpAccess } from './mcp-access.js';
import { McpAuthGuard } from './mcp-auth.guard.js';
import { McpProxy } from './mcp-proxy.js';
import { RestMcpServer } from '../rest/rest-mcp-server.js';
import { OpenApiToolSource } from '../rest/openapi-tools.js';
import { DEFAULT_MAX_RESPONSE_BYTES } from '../rest/rest-call.js';
import { YamlToolSource } from '../rest/yaml-tools.js';
import { REST_TOOL_SOURCES, RestToolRegistry, type RestToolSource } from '../rest/rest-tools.js';
import { ToolCallRateLimiter } from './rate-limiter.js';
import { DbUpstreamAuthorization, UPSTREAM_AUTHORIZATION } from './upstream-authorization.js';

export const mcpProviders: Provider[] = [
  {
    provide: McpAccess,
    useFactory: (config: GatewayConfig, verifier: AccessTokenVerifier, grants: UpstreamGrants) =>
      new McpAccess(config.env.issuer, config.upstreams.map((u) => u.name), verifier, grants),
    inject: [GATEWAY_CONFIG, AccessTokenVerifier, UPSTREAM_GRANTS],
  },
  McpAuthGuard,
  {
    provide: McpProxy,
    useFactory: (config: GatewayConfig) => new McpProxy(config.env.upstreamTimeoutMs),
    inject: [GATEWAY_CONFIG],
  },
  { provide: ToolCallRateLimiter, useFactory: () => new ToolCallRateLimiter(60, 60_000) },
  { provide: AuditLog, useFactory: (db: DataSource) => new AuditLog(db), inject: [DataSource] },
  {
    provide: UPSTREAM_AUTHORIZATION,
    useFactory: (db: DataSource, config: GatewayConfig) => new DbUpstreamAuthorization(db, config.env.encryptionKey, process.env),
    inject: [DataSource, GATEWAY_CONFIG],
  },
  {
    provide: REST_TOOL_SOURCES,
    useFactory: async (config: GatewayConfig): Promise<RestToolSource[]> => {
      const options = { timeoutMs: config.env.upstreamTimeoutMs, maxResponseBytes: DEFAULT_MAX_RESPONSE_BYTES };
      return [await OpenApiToolSource.load(config.upstreams, options), new YamlToolSource(options)];
    },
    inject: [GATEWAY_CONFIG],
  },
  {
    provide: RestToolRegistry,
    useFactory: (config: GatewayConfig, sources: RestToolSource[]) => new RestToolRegistry(config.upstreams, sources),
    inject: [GATEWAY_CONFIG, REST_TOOL_SOURCES],
  },
  { provide: RestMcpServer, useFactory: (registry: RestToolRegistry) => new RestMcpServer(registry), inject: [RestToolRegistry] },
];
