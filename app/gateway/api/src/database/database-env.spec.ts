import { loadDatabaseEnv } from './database-env.js';

const valid = {
  DATABASE_HOST: '127.0.0.1',
  DATABASE_PORT: '3306',
  DATABASE_NAME: 'mcp_gateway',
  DATABASE_USER: 'mcp_gateway',
  DATABASE_PASSWORD: 'secret',
};

describe('loadDatabaseEnv', () => {
  it('parses a complete configuration', () => {
    expect(loadDatabaseEnv(valid)).toEqual({ host: '127.0.0.1', port: 3306, database: 'mcp_gateway', username: 'mcp_gateway', password: 'secret' });
  });

  it('names every missing variable', () => {
    expect(() => loadDatabaseEnv({ DATABASE_HOST: 'x' })).toThrow('Missing environment variables: DATABASE_PORT, DATABASE_NAME, DATABASE_USER, DATABASE_PASSWORD');
  });

  it('rejects an invalid port', () => {
    expect(() => loadDatabaseEnv({ ...valid, DATABASE_PORT: '70000' })).toThrow('Invalid DATABASE_PORT');
  });

  it('uses the override database name when given', () => {
    expect(loadDatabaseEnv(valid, 'mcp_gateway_test').database).toBe('mcp_gateway_test');
  });
});
