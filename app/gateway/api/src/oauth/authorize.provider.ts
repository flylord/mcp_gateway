import type { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { UpstreamStore } from '../config/upstream-store.js';
import { AUTH_CODE_STORE, type AuthCodeStore, DbAuthCodeStore } from './auth-codes.js';
import { AuthorizationService, UPSTREAM_GRANTS, type UpstreamGrants } from './authorize.js';
import { ClientMetadataResolver } from './client-metadata.js';
import { DbUpstreamGrants } from './db-grants.js';
import { PendingAuthorizations } from './pending-authorizations.js';

export const authorizeProviders: Provider[] = [
  { provide: PendingAuthorizations, useValue: new PendingAuthorizations() },
  { provide: AUTH_CODE_STORE, useFactory: (db: DataSource): AuthCodeStore => new DbAuthCodeStore(db), inject: [DataSource] },
  { provide: UPSTREAM_GRANTS, useFactory: (db: DataSource): UpstreamGrants => new DbUpstreamGrants(db), inject: [DataSource] },
  {
    provide: AuthorizationService,
    useFactory: (
      config: GatewayConfig,
      clients: ClientMetadataResolver,
      pending: PendingAuthorizations,
      grants: UpstreamGrants,
      codes: AuthCodeStore,
      upstreams: UpstreamStore,
    ): AuthorizationService =>
      new AuthorizationService(
        { issuer: config.env.issuer, upstreams },
        clients,
        pending,
        grants,
        codes,
      ),
    inject: [GATEWAY_CONFIG, ClientMetadataResolver, PendingAuthorizations, UPSTREAM_GRANTS, AUTH_CODE_STORE, UpstreamStore],
  },
];
