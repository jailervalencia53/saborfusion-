export function databaseUrl(): string {
  if (process.env.TABLE_DATABASE_URL) return process.env.TABLE_DATABASE_URL;
  if (!process.env.TABLE_DB_PASSWORD) throw new Error('Define TABLE_DB_PASSWORD o TABLE_DATABASE_URL');
  const url = new URL('postgresql://localhost');
  url.hostname = process.env.TABLE_DB_HOST ?? '127.0.0.1';
  url.port = process.env.TABLE_DB_PORT ?? process.env.POSTGRES_PORT ?? '15432';
  url.username = process.env.TABLE_DB_USER ?? 'table_service';
  url.password = process.env.TABLE_DB_PASSWORD;
  url.pathname = '/' + (process.env.TABLE_DB_NAME ?? 'saborfusion_table');
  return url.toString();
}
