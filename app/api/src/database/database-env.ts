export interface DatabaseEnv {
  host: string;
  port: number;
  database: string;
  username: string;
  password: string;
}

const REQUIRED = ['DATABASE_HOST', 'DATABASE_PORT', 'DATABASE_NAME', 'DATABASE_USER', 'DATABASE_PASSWORD'] as const;

export function loadDatabaseEnv(source: Record<string, string | undefined> = process.env, databaseOverride?: string): DatabaseEnv {
  const missing = REQUIRED.filter((key) => !source[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`Missing environment variables: ${missing.join(', ')}`);
  }
  const port = Number(source.DATABASE_PORT);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid DATABASE_PORT: "${source.DATABASE_PORT}"`);
  }
  return {
    host: source.DATABASE_HOST!.trim(),
    port,
    database: databaseOverride ?? source.DATABASE_NAME!.trim(),
    username: source.DATABASE_USER!.trim(),
    password: source.DATABASE_PASSWORD!,
  };
}
