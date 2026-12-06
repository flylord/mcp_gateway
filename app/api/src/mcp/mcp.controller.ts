import { All, BadGatewayException, Controller, ForbiddenException, GatewayTimeoutException, Inject, Param, Req, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { McpAuthGuard, type McpRequest } from './mcp-auth.guard.js';
import { McpProxy } from './mcp-proxy.js';
import { UPSTREAM_AUTHORIZATION, type UpstreamAuthorization } from './upstream-authorization.js';

/** Entry for /mcp/<name>: guarded passthrough to the named upstream. */
@Controller('mcp')
@UseGuards(McpAuthGuard)
export class McpController {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
    @Inject(UPSTREAM_AUTHORIZATION) private readonly credentials: UpstreamAuthorization,
    private readonly proxy: McpProxy,
  ) {}

  @All(':name')
  async handle(@Param('name') name: string, @Req() req: McpRequest, @Res() res: Response): Promise<void> {
    const upstream = this.config.upstreams.find((u) => u.name === name)!;
    const credential = await this.credentials.authorization(upstream, req.mcpClaims!.userId);
    if (credential.kind === 'missing') throw new ForbiddenException({ error: 'missing_credential', error_description: `No credential is stored for upstream "${name}"` });
    const outcome = await this.proxy.forward({ url: upstream.url, authorization: credential.authorization }, req, res);
    switch (outcome.kind) {
      case 'unreachable':
        throw new BadGatewayException({ error: 'upstream_unavailable', error_description: 'The upstream server is not reachable' });
      case 'timeout':
        throw new GatewayTimeoutException({ error: 'upstream_timeout', error_description: 'The upstream server did not respond in time' });
      case 'credential_rejected':
        throw new BadGatewayException({ error: 'upstream_credential_rejected', error_description: `The upstream server rejected the credential for "${name}"` });
    }
  }
}
