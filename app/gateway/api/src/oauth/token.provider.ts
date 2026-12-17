import type { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { AccessTokenIssuer, AccessTokenVerifier } from './access-tokens.js';
import { AUTH_CODE_STORE, type AuthCodeStore } from './auth-codes.js';
import { UPSTREAM_GRANTS, type UpstreamGrants } from './authorize.js';
import { DbRefreshTokenStore } from './refresh-tokens.js';
import { TokenService } from './token.js';

export const tokenProviders: Provider[] = [
  { provide: DbRefreshTokenStore, useFactory: (db: DataSource) => new DbRefreshTokenStore(db), inject: [DataSource] },
  {
    provide: AccessTokenIssuer,
    useFactory: (db: DataSource, config: GatewayConfig) => new AccessTokenIssuer(db, { issuer: config.env.issuer, key: config.env.jwtSigningKey }),
    inject: [DataSource, GATEWAY_CONFIG],
  },
  {
    provide: AccessTokenVerifier,
    useFactory: (db: DataSource, config: GatewayConfig) => new AccessTokenVerifier(db, { issuer: config.env.issuer, key: config.env.jwtSigningKey }),
    inject: [DataSource, GATEWAY_CONFIG],
  },
  {
    provide: TokenService,
    useFactory: (
      config: GatewayConfig,
      db: DataSource,
      codes: AuthCodeStore,
      refresh: DbRefreshTokenStore,
      access: AccessTokenIssuer,
      grants: UpstreamGrants,
    ) => new TokenService({ issuer: config.env.issuer }, db, codes, refresh, access, grants),
    inject: [GATEWAY_CONFIG, DataSource, AUTH_CODE_STORE, DbRefreshTokenStore, AccessTokenIssuer, UPSTREAM_GRANTS],
  },
];
