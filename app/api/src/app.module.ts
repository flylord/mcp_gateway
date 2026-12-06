import { type DynamicModule, Module } from '@nestjs/common';
import { GATEWAY_CONFIG } from './config/gateway-config.token.js';
import type { GatewayConfig } from './config/load-config.js';
import { HealthController } from './health/health.controller.js';
import { AuthorizeController } from './oauth/authorize.controller.js';
import { authorizeProviders } from './oauth/authorize.provider.js';
import { clientMetadataProviders } from './oauth/client-metadata.provider.js';
import { DiscoveryController } from './oauth/discovery.controller.js';
import { McpChallengeController } from './oauth/mcp-challenge.controller.js';

@Module({})
export class AppModule {
  static forRoot(config: GatewayConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, AuthorizeController, DiscoveryController, McpChallengeController],
      providers: [{ provide: GATEWAY_CONFIG, useValue: config }, ...clientMetadataProviders, ...authorizeProviders],
    };
  }
}
