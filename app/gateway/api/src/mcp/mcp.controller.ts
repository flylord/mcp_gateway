import { All, BadGatewayException, Controller, GatewayTimeoutException, HttpException, HttpStatus, Inject, NotFoundException, Param, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { AuditLog } from './audit-log.js';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { UpstreamStore } from '../config/upstream-store.js';
import { McpAuthGuard, type McpRequest } from './mcp-auth.guard.js';
import { McpProxy } from './mcp-proxy.js';
import { RestMcpServer } from '../rest/rest-mcp-server.js';
import { missingCredentialReply } from './missing-credential.js';
import { ToolCallRateLimiter } from './rate-limiter.js';
import { toolCalls } from './tool-calls.js';
import { UPSTREAM_AUTHORIZATION, type UpstreamAuthorization } from './upstream-authorization.js';

/** Entry for /mcp/<name>: guarded passthrough to the named upstream, or the gateway's own MCP server for rest upstreams. */
@Controller('mcp')
@UseGuards(McpAuthGuard)
export class McpController {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
    @Inject(UPSTREAM_AUTHORIZATION) private readonly credentials: UpstreamAuthorization,
    private readonly proxy: McpProxy,
    private readonly restServer: RestMcpServer,
    private readonly rateLimiter: ToolCallRateLimiter,
    private readonly audit: AuditLog,
    private readonly upstreams: UpstreamStore,
  ) {}

  @All(':name')
  async handle(@Param('name') name: string, @Req() req: McpRequest, @Res() res: Response): Promise<void> {
    const upstream = await this.upstreams.get(name);
    if (upstream === undefined) throw new NotFoundException();
    const calls = req.method === 'POST' ? toolCalls((req as McpRequest & { rawBody?: Buffer }).rawBody) : [];
    const startedAt = new Date();
    const userId = req.mcpClaims!.userId;
    const log = (status: string): void => {
      if (status !== 'ok') res.locals.connectionResult = status;
      void this.audit.record({ userId, upstream: name, startedAt, durationMs: Date.now() - startedAt.getTime(), status }, calls);
    };
    const decision = this.rateLimiter.take(userId, calls.length);
    if (!decision.allowed) {
      log('rate_limited');
      res.setHeader('Retry-After', String(decision.retryAfterSeconds));
      throw new HttpException({ error: 'rate_limited', error_description: 'Too many tool calls, try again later' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const credential = await this.credentials.authorization(upstream, userId);
    if (credential.kind === 'missing') {
      log('missing_credential');
      const reply = missingCredentialReply(req.method, (req as McpRequest & { rawBody?: Buffer }).rawBody, name, `${this.config.env.issuer}/tokens`);
      if (reply.status === 405) res.setHeader('Allow', 'POST');
      if (reply.body === undefined) res.status(reply.status).end();
      else res.status(reply.status).json(reply.body);
      return;
    }
    if (upstream.type === 'rest') {
      const served = await this.restServer.handle(upstream, credential.header, req, res);
      log(served.status < 400 ? 'ok' : `http_${served.status}`);
      return;
    }
    const outcome = await this.proxy.forward({ url: upstream.url, header: credential.header }, req, res);
    switch (outcome.kind) {
      case 'relayed':
        log(outcome.status < 400 ? 'ok' : `http_${outcome.status}`);
        return;
      case 'unreachable':
        log('upstream_unavailable');
        throw new BadGatewayException({ error: 'upstream_unavailable', error_description: 'The upstream server is not reachable' });
      case 'timeout':
        log('upstream_timeout');
        throw new GatewayTimeoutException({ error: 'upstream_timeout', error_description: 'The upstream server did not respond in time' });
      case 'credential_rejected':
        log('upstream_credential_rejected');
        throw new BadGatewayException({ error: 'upstream_credential_rejected', error_description: `The upstream server rejected the credential for "${name}"` });
    }
  }
}
