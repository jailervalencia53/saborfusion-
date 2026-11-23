import { defineConfig } from 'prisma/config';
import { menuDatabaseUrl } from './infrastructure/database-url';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node dist/seed.js' },
  datasource: { url: menuDatabaseUrl() },
});
