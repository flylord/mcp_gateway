import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { type GatewayEnv, loadGatewayEnv } from './gateway-env.js';
import { parseUpstreams, type Upstream } from './upstreams.js';

export interface GatewayConfig {
  env: GatewayEnv;
  upstreams: Upstream[];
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

/** Loads .env values and upstreams.yaml (UPSTREAMS_FILE, default ./upstreams.yaml); throws ConfigError listing all problems. */
export function loadConfig(source: Record<string, string | undefined> = process.env): GatewayConfig {
  const problems: string[] = [];
  const env = attempt(problems, () => loadGatewayEnv(source));
  const file = resolve(source.UPSTREAMS_FILE?.trim() || 'upstreams.yaml');
  const upstreams = attempt(problems, () => {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      throw new Error(`upstreams.yaml: cannot read ${file}: ${(error as Error).message}`);
    }
    return parseUpstreams(text, source, dirname(file));
  });
  if (!env || !upstreams) throw new ConfigError(problems);
  return { env, upstreams };
}
