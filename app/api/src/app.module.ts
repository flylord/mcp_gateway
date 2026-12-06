import { type DynamicModule, Module } from '@nestjs/common';
import { GATEWAY_CONFIG } from './config/gateway-config.token.js';
import type { GatewayConfig } from './config/load-config.js';
import { HealthController } from './health/health.controller.js';
import { clientMetadataProviders } from './oauth/client-metadata.provider.js';
import { DiscoveryController } from './oauth/discovery.controller.js';
import { McpChallengeController } from './oauth/mcp-challenge.controller.js';

@Module({})
export class AppModule {
  static forRoot(config: GatewayConfig): DynamicModule {
    return {
      module: AppModule,
      controllers: [HealthController, DiscoveryController, McpChallengeController],
      providers: [{ provide: GATEWAY_CONFIG, useValue: config }, ...clientMetadataProviders],
    };
  }
}
