import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ConfigError, loadConfig } from './load-config.js';

const env = {
  DATABASE_HOST: 'h',
  DATABASE_PORT: '3306',
  DATABASE_NAME: 'n',
  DATABASE_USER: 'u',
  DATABASE_PASSWORD: 'p',
  GATEWAY_ISSUER: 'https://mcp.example.com',
  GATEWAY_ENCRYPTION_KEY: Buffer.alloc(32).toString('base64'),
  GATEWAY_JWT_SIGNING_KEY: Buffer.alloc(32).toString('base64'),
};

describe('loadConfig', () => {
  const dir = mkdtempSync(join(tmpdir(), 'gw-config-'));
  const file = join(dir, 'upstreams.yaml');
  writeFileSync(file, 'upstreams:\n  - { name: a, url: "https://a.test/mcp", auth: { type: bearer, mode: per_user } }\n');

  it('loads env and the upstreams file', () => {
    const config = loadConfig({ ...env, UPSTREAMS_FILE: file });
    expect(config.upstreams.map((u) => u.name)).toEqual(['a']);
  });

  it('reports a missing upstreams file', () => {
    expect(() => loadConfig({ ...env, UPSTREAMS_FILE: join(dir, 'missing.yaml') })).toThrow(ConfigError);
    expect(() => loadConfig({ ...env, UPSTREAMS_FILE: join(dir, 'missing.yaml') })).toThrow('cannot read');
  });

  it('collects env and upstream errors together', () => {
    try {
      loadConfig({ UPSTREAMS_FILE: join(dir, 'missing.yaml') });
      throw new Error('expected failure');
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).problems).toHaveLength(2);
    }
  });
});
