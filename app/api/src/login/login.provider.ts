import type { Provider } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { LoginService } from '../auth/login-service.js';
import { GATEWAY_CONFIG } from '../config/gateway-config.token.js';
import type { GatewayConfig } from '../config/load-config.js';
import { LoginCsrf } from './csrf.js';
import { PasswordChangeTickets } from './password-change-tickets.js';

export const loginProviders: Provider[] = [
  {
    provide: LoginService,
    useFactory: (config: GatewayConfig, db: DataSource): LoginService =>
      new LoginService(db, { encryptionKey: config.env.encryptionKey, lockMinutes: config.env.loginLockMinutes }),
    inject: [GATEWAY_CONFIG, DataSource],
  },
  { provide: LoginCsrf, useFactory: (config: GatewayConfig): LoginCsrf => new LoginCsrf(config.env.jwtSigningKey), inject: [GATEWAY_CONFIG] },
  { provide: PasswordChangeTickets, useValue: new PasswordChangeTickets() },
];
