import { loadDatabaseEnv } from './database-env.js';

const valid = { DATABASE_URL: 'mysql://mcp_gateway:secret@127.0.0.1:3306/mcp_gateway' };

describe('loadDatabaseEnv', () => {
  it('parses a DSN', () => {
    expect(loadDatabaseEnv(valid)).toEqual({ host: '127.0.0.1', port: 3306, database: 'mcp_gateway', username: 'mcp_gateway', password: 'secret' });
  });

  it('decodes an encoded password and defaults the port', () => {
    expect(loadDatabaseEnv({ DATABASE_URL: 'mysql://u:p%40ss%3Aw@db/n' })).toMatchObject({ host: 'db', port: 3306, password: 'p@ss:w' });
  });

  it('names a missing variable', () => {
    expect(() => loadDatabaseEnv({})).toThrow('Missing environment variables: DATABASE_URL');
  });

  it('rejects a DSN that is not a URL', () => {
    expect(() => loadDatabaseEnv({ DATABASE_URL: 'nope' })).toThrow('Invalid DATABASE_URL');
  });

  it('rejects another scheme', () => {
    expect(() => loadDatabaseEnv({ DATABASE_URL: 'postgres://u:p@h/n' })).toThrow('scheme must be mysql or mariadb');
  });

  it('rejects a DSN without database name', () => {
    expect(() => loadDatabaseEnv({ DATABASE_URL: 'mysql://u:p@h:3306/' })).toThrow('Invalid DATABASE_URL');
  });

  it('reads another variable when given', () => {
    expect(loadDatabaseEnv({ DATABASE_TEST_URL: 'mysql://u:p@h/mcp_gateway_test' }, 'DATABASE_TEST_URL').database).toBe('mcp_gateway_test');
  });
});
