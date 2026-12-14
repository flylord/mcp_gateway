import { type GatewayEnv, loadGatewayEnv } from './gateway-env.js';

export interface GatewayConfig {
  env: GatewayEnv;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

function attempt<T>(problems: string[], fn: () => T): T | undefined {
  try {
    return fn();
  } catch (error) {
    problems.push((error as Error).message);
    return undefined;
  }
}

/** Loads .env values; throws ConfigError listing all problems. */
export function loadConfig(source: Record<string, string | undefined> = process.env): GatewayConfig {
  const problems: string[] = [];
  const env = attempt(problems, () => loadGatewayEnv(source));
  if (!env) throw new ConfigError(problems);
  return { env };
}
