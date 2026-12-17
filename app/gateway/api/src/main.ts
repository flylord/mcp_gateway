import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app-setup.js';
import { ConfigError, loadConfig } from './config/load-config.js';
import { describeError } from './errors/describe-error.js';

async function bootstrap(): Promise<void> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    console.error(error.message);
    process.exit(1);
  }
  const app = await NestFactory.create(AppModule.forRoot(config), { rawBody: true });
  configureApp(app, config.env);
  await app.listen(config.env.port);
}

const processLogger = new Logger('Process');
process.on('unhandledRejection', (reason) => processLogger.error(`Unhandled promise rejection: ${describeError(reason)}`));
process.on('uncaughtException', (error) => {
  processLogger.error(`Uncaught exception, exiting: ${describeError(error)}`);
  process.exit(1);
});

bootstrap().catch((error: unknown) => {
  processLogger.error(`Gateway failed to start: ${describeError(error)}`);
  process.exit(1);
});
