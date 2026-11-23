// Usado por runtime y seed, sin incorporar las credenciales de otros servicios.
export function databaseUrlFromEnvironment(): string {
  if (process.env.MENU_DATABASE_URL) return process.env.MENU_DATABASE_URL;
  const password = process.env.MENU_DB_PASSWORD;
  if (!password) throw new Error('Define MENU_DB_PASSWORD o MENU_DATABASE_URL');
  const url = new URL('postgresql://localhost');
  url.hostname = process.env.MENU_DB_HOST ?? '127.0.0.1';
  url.port = process.env.MENU_DB_PORT ?? process.env.POSTGRES_PORT ?? '15432';
  url.username = process.env.MENU_DB_USER ?? 'menu_service';
  url.password = password;
  url.pathname = '/' + (process.env.MENU_DB_NAME ?? 'saborfusion_menu');
  return url.toString();
}
