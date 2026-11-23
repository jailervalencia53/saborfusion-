import { config } from 'dotenv';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';
import { databaseUrl } from './src/database-url';

config({ path: resolve(__dirname, '../../.env'), quiet: true });
export default defineConfig({ schema: 'prisma/schema.prisma', migrations: { path: 'prisma/migrations', seed: 'node dist/seed.js' }, datasource: { url: databaseUrl() } });
