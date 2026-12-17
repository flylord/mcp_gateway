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
  it('loads env', () => {
    expect(loadConfig(env).env.issuer).toBe('https://mcp.example.com');
  });

  it('reports env problems as ConfigError', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });
});
