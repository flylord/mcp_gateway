export interface DatabaseEnv {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

export function loadDatabaseEnv(source: Record<string, string | undefined> = process.env, key = 'DATABASE_URL'): DatabaseEnv {
  const dsn = source[key]?.trim();
  if (!dsn) {
    throw new Error(`Missing environment variables: ${key}`);
  }
  let url: URL;
  try {
    url = new URL(dsn);
  } catch {
    throw new Error(`Invalid ${key}: not a URL`);
  }
  if (url.protocol !== 'mysql:' && url.protocol !== 'mariadb:') {
    throw new Error(`Invalid ${key}: scheme must be mysql or mariadb`);
  }
  const port = url.port === '' ? 3306 : Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid ${key}: bad port`);
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ''));
  const username = decodeURIComponent(url.username);
  if (!url.hostname || !database || database.includes('/') || !username) {
    throw new Error(`Invalid ${key}: expected mysql://user:password@host:port/database`);
  }
  return { host: url.hostname, port, database, username, password: decodeURIComponent(url.password) };
}
