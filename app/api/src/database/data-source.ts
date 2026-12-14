import 'reflect-metadata';
import { DataSource, type DataSourceOptions } from 'typeorm';
import type { DatabaseEnv } from './database-env.js';
import { InitialSchema1765000000000 } from './migrations/1765000000000-initial-schema.js';
import { PasswordChangeRequired1765100000000 } from './migrations/1765100000000-password-change-required.js';
import { TokenGeneration1765200000000 } from './migrations/1765200000000-token-generation.js';
import { UpstreamsTable1765300000000 } from './migrations/1765300000000-upstreams-table.js';

export const migrations = [InitialSchema1765000000000, PasswordChangeRequired1765100000000, TokenGeneration1765200000000, UpstreamsTable1765300000000];

export function dataSourceOptions(env: DatabaseEnv): DataSourceOptions {
  return {
    type: 'mysql',
    host: env.host,
    port: env.port,
    username: env.username,
    password: env.password,
    database: env.database,
    charset: 'utf8mb4_unicode_ci',
    timezone: 'Z',
    migrations,
    migrationsRun: false,
    synchronize: false,
  };
}

export function createDataSource(env: DatabaseEnv): DataSource {
  return new DataSource(dataSourceOptions(env));
}
