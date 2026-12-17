import { loadGatewayEnv } from './gateway-env.js';

const key = (bytes: number) => Buffer.alloc(bytes, 7).toString('base64');

const valid = {
  DATABASE_HOST: '127.0.0.1',
  DATABASE_PORT: '3306',
  DATABASE_NAME: 'mcp_gateway',
  DATABASE_USER: 'mcp_gateway',
  DATABASE_PASSWORD: 'secret',
  GATEWAY_ISSUER: 'https://mcp.example.com',
  GATEWAY_ENCRYPTION_KEY: key(32),
  GATEWAY_JWT_SIGNING_KEY: key(32),
};

describe('loadGatewayEnv', () => {
  it('parses a complete configuration', () => {
    const env = loadGatewayEnv(valid);
    expect(env.issuer).toBe('https://mcp.example.com');
    expect(env.port).toBe(3010);
    expect(env.encryptionKey).toHaveLength(32);
    expect(env.jwtSigningKey).toHaveLength(32);
    expect(env.database.database).toBe('mcp_gateway');
  });

  it('defaults the proxy body limit to 10mb and accepts a custom size', () => {
    expect(loadGatewayEnv(valid).proxyBodyLimit).toBe('10mb');
    expect(loadGatewayEnv({ ...valid, PROXY_BODY_LIMIT: '512kb' }).proxyBodyLimit).toBe('512kb');
    expect(() => loadGatewayEnv({ ...valid, PROXY_BODY_LIMIT: 'lots' })).toThrow('PROXY_BODY_LIMIT');
  });

  it('defaults the upstream timeout to 30 seconds and accepts a custom value', () => {
    expect(loadGatewayEnv(valid).upstreamTimeoutMs).toBe(30000);
    expect(loadGatewayEnv({ ...valid, UPSTREAM_TIMEOUT_MS: '5000' }).upstreamTimeoutMs).toBe(5000);
    expect(() => loadGatewayEnv({ ...valid, UPSTREAM_TIMEOUT_MS: '0' })).toThrow('UPSTREAM_TIMEOUT_MS');
  });

  it('names every missing variable', () => {
    expect(() => loadGatewayEnv({})).toThrow('GATEWAY_ISSUER, GATEWAY_ENCRYPTION_KEY, GATEWAY_JWT_SIGNING_KEY');
  });

  it('requires an https issuer without path, except on localhost', () => {
    expect(() => loadGatewayEnv({ ...valid, GATEWAY_ISSUER: 'http://mcp.example.com' })).toThrow('GATEWAY_ISSUER');
    expect(() => loadGatewayEnv({ ...valid, GATEWAY_ISSUER: 'https://mcp.example.com/x' })).toThrow('GATEWAY_ISSUER');
    expect(loadGatewayEnv({ ...valid, GATEWAY_ISSUER: 'http://localhost:3000/' }).issuer).toBe('http://localhost:3000');
  });

  it('requires a 32 byte base64 encryption key and a signing key of at least 32 bytes', () => {
    expect(() => loadGatewayEnv({ ...valid, GATEWAY_ENCRYPTION_KEY: key(16) })).toThrow('GATEWAY_ENCRYPTION_KEY');
    expect(() => loadGatewayEnv({ ...valid, GATEWAY_JWT_SIGNING_KEY: key(16) })).toThrow('GATEWAY_JWT_SIGNING_KEY');
    expect(() => loadGatewayEnv({ ...valid, GATEWAY_ENCRYPTION_KEY: 'not base64!' })).toThrow('GATEWAY_ENCRYPTION_KEY');
  });

  it('reads LOGIN_LOCK_MINUTES with a default of 15', () => {
    expect(loadGatewayEnv(valid).loginLockMinutes).toBe(15);
    expect(loadGatewayEnv({ ...valid, LOGIN_LOCK_MINUTES: '60' }).loginLockMinutes).toBe(60);
    expect(() => loadGatewayEnv({ ...valid, LOGIN_LOCK_MINUTES: '0' })).toThrow('LOGIN_LOCK_MINUTES');
  });

  it('rejects an invalid PORT', () => {
    expect(() => loadGatewayEnv({ ...valid, PORT: 'abc' })).toThrow('Invalid PORT');
  });
});
