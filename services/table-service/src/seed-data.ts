import { randomUUID } from 'node:crypto';
import type { PrismaClient } from './generated/prisma/client';
export async function seedTables(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async tx => {
    for (let number = 1; number <= 10; number++) {
      await tx.table.upsert({ where: { number }, update: {}, create: { id: randomUUID(), number, capacity: number <= 7 ? 4 : 8 } });
    }
  });
}
