import type { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { ActivationLinks } from '../auth/activation-links.js';
import { LoginService } from '../auth/login-service.js';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { LoginCsrf } from './csrf.js';
import { PasswordChangeTickets } from './password-change-tickets.js';
import { UserCredentials } from '../tokens/user-credentials.js';
import { WebSessions } from '../tokens/web-sessions.js';

export const loginProviders: Provider[] = [
  {
    provide: LoginService,
    useFactory: (config: GatewayConfig, db: DataSource): LoginService =>
      new LoginService(db, { encryptionKey: config.env.encryptionKey, lockMinutes: config.env.loginLockMinutes }),
    inject: [GATEWAY_CONFIG, DataSource],
  },
  { provide: LoginCsrf, useFactory: (config: GatewayConfig): LoginCsrf => new LoginCsrf(config.env.jwtSigningKey), inject: [GATEWAY_CONFIG] },
  {
    provide: ActivationLinks,
    useFactory: (config: GatewayConfig, db: DataSource): ActivationLinks =>
      new ActivationLinks(db, { encryptionKey: config.env.encryptionKey, issuer: config.env.issuer }),
    inject: [GATEWAY_CONFIG, DataSource],
  },
  { provide: PasswordChangeTickets, useValue: new PasswordChangeTickets() },
  { provide: WebSessions, useValue: new WebSessions() },
  {
    provide: UserCredentials,
    useFactory: (config: GatewayConfig, db: DataSource): UserCredentials => new UserCredentials(db, config.env.encryptionKey),
    inject: [GATEWAY_CONFIG, DataSource],
  },
];
