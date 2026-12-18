import { DataSource } from 'typeorm';
import { createConnectionLog } from './connection-log.js';
import { ConnectionLogStore } from './connection-log-store.js';
import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { GatewayEnv } from './config/gateway-env.js';
import { AllExceptionsFilter } from './errors/all-exceptions.filter.js';

/** Settings applied to the Nest app after creation, shared by main and tests. */
export function configureApp(app: INestApplication, env: GatewayEnv): void {
  app.use(createConnectionLog(new ConnectionLogStore(app.get(DataSource))));
  (app as NestExpressApplication).useBodyParser('json', { limit: env.proxyBodyLimit });
  app.useGlobalFilters(new AllExceptionsFilter());
}
