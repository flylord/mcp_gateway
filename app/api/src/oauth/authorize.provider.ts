import type { Provider } from '@nestjs/common';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { AUTH_CODE_STORE, type AuthCodeStore, InMemoryAuthCodeStore } from './auth-codes.js';
import { AuthorizationService, UPSTREAM_GRANTS, type UpstreamGrants } from './authorize.js';
import { ClientMetadataResolver } from './client-metadata.js';
import { PendingAuthorizations } from './pending-authorizations.js';

/** Denies every upstream until grants are read from the database. */
const denyAllGrants: UpstreamGrants = { isAllowed: async () => false };

export const authorizeProviders: Provider[] = [
  { provide: PendingAuthorizations, useValue: new PendingAuthorizations() },
  { provide: AUTH_CODE_STORE, useValue: new InMemoryAuthCodeStore() },
  { provide: UPSTREAM_GRANTS, useValue: denyAllGrants },
  {
    provide: AuthorizationService,
    useFactory: (
      config: GatewayConfig,
      clients: ClientMetadataResolver,
      pending: PendingAuthorizations,
      grants: UpstreamGrants,
      codes: AuthCodeStore,
    ): AuthorizationService =>
      new AuthorizationService(
        { issuer: config.env.issuer, upstreams: config.upstreams.map((u) => u.name) },
        clients,
        pending,
        grants,
        codes,
      ),
    inject: [GATEWAY_CONFIG, ClientMetadataResolver, PendingAuthorizations, UPSTREAM_GRANTS, AUTH_CODE_STORE],
  },
];
