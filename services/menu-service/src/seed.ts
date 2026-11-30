import { config } from 'dotenv';
import { resolve } from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';
import { databaseUrlFromEnvironment } from './database-url';
import { seedPantry } from './pantry-seed';

config({ path: resolve(__dirname, '../../../.env'), quiet: true });

const categories = [
  { id: '00000000-0000-4000-8000-000000000001', name: 'Entradas', description: 'Entradas peruanas para compartir.' },
  { id: '00000000-0000-4000-8000-000000000002', name: 'Fondos criollos', description: 'Platos de la cocina criolla peruana.' },
  { id: '00000000-0000-4000-8000-000000000003', name: 'Mar y costa', description: 'Platos con pescados y mariscos.' },
  { id: '00000000-0000-4000-8000-000000000004', name: 'Postres', description: 'Dulces tradicionales peruanos.' },
];
const dishes: [number, string, string, string, number][] = [
  [0, 'Papa a la huancaína', 'Papas con salsa de ají amarillo, queso y aceituna.', '16.00', 10],
  [0, 'Causa limeña', 'Papa amarilla con limón y ají, rellena de pollo.', '20.00', 15],
  [0, 'Anticuchos', 'Brochetas de corazón con papa y choclo.', '25.00', 20],
  [1, 'Lomo saltado', 'Res salteada con cebolla y tomate, arroz y papas.', '38.00', 25],
  [1, 'Ají de gallina', 'Pollo deshilachado en salsa cremosa de ají amarillo.', '30.00', 20],
  [1, 'Arroz con pollo', 'Arroz al culantro acompañado de pollo y salsa criolla.', '28.00', 25],
  [2, 'Ceviche clásico', 'Pescado marinado con limón, cebolla y ají.', '36.00', 15],
  [2, 'Arroz con mariscos', 'Arroz sazonado con una selección de mariscos.', '40.00', 30],
  [2, 'Jalea mixta', 'Pescados y mariscos crujientes con salsa criolla.', '42.00', 25],
  [3, 'Suspiro a la limeña', 'Manjar de leche cubierto con merengue.', '14.00', 5],
  [3, 'Mazamorra morada', 'Postre de maíz morado con frutas y especias.', '10.00', 5],
  [3, 'Arroz con leche', 'Arroz cremoso con leche y canela.', '10.00', 5],
];

async function seed(): Promise<void> {
  if ((process.env.NODE_ENV ?? 'development') !== 'development') throw new Error('El seed solo se permite en desarrollo');
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrlFromEnvironment() }) });
  try {
    const pantryOnly = process.argv.includes('--pantry-only');
    await prisma.$transaction(async (tx) => {
      if (pantryOnly) return seedPantry(tx);
      for (const category of categories) {
        await tx.category.upsert({ where: { id: category.id }, update: {}, create: category });
      }
      for (const [index, [category, name, description, price, preparationMinutes]] of dishes.entries()) {
        const id = `00000000-0000-4000-8000-${String(index + 101).padStart(12, '0')}`;
        await tx.product.upsert({ where: { id }, update: {}, create: { id, categoryId: categories[category]!.id, name, description, price, preparationMinutes } });
      }
      await seedPantry(tx);
    });
    if (pantryOnly) { console.log('Insumos y recetas iniciales verificados.'); return; }
    console.log('Seed de desarrollo: 4 categorías y 12 platos verificados. PEN y tiempos ilustrativos; registros existentes conservados.');
  } finally { await prisma.$disconnect(); }
}
void seed().catch(() => { console.error('No se pudo completar el seed de menú'); process.exitCode = 1; });
