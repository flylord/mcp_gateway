import { Controller, Get, Inject, NotFoundException, Param } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { UpstreamStore } from '../config/upstream-store.js';
import { authorizationServerMetadata, protectedResourceMetadata, resourceUrl } from './discovery.js';

@Controller('.well-known')
export class DiscoveryController {
  constructor(
    @Inject(GATEWAY_CONFIG) private readonly config: GatewayConfig,
    private readonly upstreams: UpstreamStore,
  ) {}

  @Get('oauth-authorization-server')
  authorizationServer() {
    return authorizationServerMetadata(this.config.env.issuer);
  }

  @Get('oauth-protected-resource')
  rootResource() {
    return protectedResourceMetadata(this.config.env.issuer, this.config.env.issuer);
  }

  @Get('oauth-protected-resource/mcp/:name')
  async upstreamResource(@Param('name') name: string) {
    if ((await this.upstreams.get(name)) === undefined) throw new NotFoundException();
    return protectedResourceMetadata(this.config.env.issuer, resourceUrl(this.config.env.issuer, name));
  }
}
