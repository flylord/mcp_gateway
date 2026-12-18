import { type DynamicModule, Module } from "@nestjs/common";
import { GATEWAY_CONFIG } from "./config/gateway-config.token.js";
import type { GatewayConfig } from "./config/load-config.js";
import { UpstreamStore } from "./config/upstream-store.js";
import { DatabaseModule } from "./database/database.module.js";
import { HealthController } from "./health/health.controller.js";
import { ActivationController } from "./login/activation.controller.js";
import { LoginController } from "./login/login.controller.js";
import { loginProviders } from "./login/login.provider.js";
import { McpController } from "./mcp/mcp.controller.js";
import { mcpProviders } from "./mcp/mcp.provider.js";
import { AuthorizeController } from "./oauth/authorize.controller.js";
import { authorizeProviders } from "./oauth/authorize.provider.js";
import { clientMetadataProviders } from "./oauth/client-metadata.provider.js";
import { DiscoveryController } from "./oauth/discovery.controller.js";
import { TokenController } from "./oauth/token.controller.js";
import { tokenProviders } from "./oauth/token.provider.js";
import { TokensController } from "./tokens/tokens.controller.js";
import { DataSource } from "typeorm";

@Module({})
export class AppModule {
  static forRoot(config: GatewayConfig): DynamicModule {
    return {
      module: AppModule,
      imports: [DatabaseModule.forRoot(config.env.database)],
      controllers: [
        HealthController,
        AuthorizeController,
        DiscoveryController,
        McpController,
        LoginController,
        ActivationController,
        TokenController,
        TokensController,
      ],
      providers: [
        { provide: GATEWAY_CONFIG, useValue: config },
        {
          provide: UpstreamStore,
          useFactory: (db: DataSource) => new UpstreamStore(db),
          inject: [DataSource],
        },
        ...clientMetadataProviders,
        ...authorizeProviders,
        ...loginProviders,
        ...tokenProviders,
        ...mcpProviders,
      ],
    };
  }
}
