import { config } from 'dotenv';
import { resolve } from 'node:path';
import { databaseUrlFromEnvironment } from '../src/database-url';

config({ path: resolve(__dirname, '../../../.env'), quiet: true });

export function menuDatabaseUrl(): string {
  return databaseUrlFromEnvironment();
}
