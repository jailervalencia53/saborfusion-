import { config } from 'dotenv';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';
import { databaseUrl } from './database-url';
import { seedTables } from './seed-data';
config({ path: resolve(__dirname, '../../../.env'), quiet: true });
async function main(): Promise<void> {
  if ((process.env.NODE_ENV ?? 'development') !== 'development') throw new Error('Seed exclusivo de desarrollo');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl() }) });
  try { await seedTables(prisma); console.log('10 mesas verificadas: 01–07 capacidad 4, 08–10 capacidad 8. Mesas existentes conservadas.'); }
  finally { await prisma.$disconnect(); }
}
void main().catch(() => { console.error('No se pudo completar el seed de mesas'); process.exitCode = 1; });
