import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from './generated/prisma/client';
import { PrismaService } from './prisma.service';

interface StockLine {
  productId: string;
  quantity: number;
  name?: string;
}

export interface StockView {
  productId: string;
  quantity: number | null;
  reserved: number;
  availableQuantity: number | null;
  version: number;
}

@Injectable()
export class InventoryService {
  constructor(private readonly db: PrismaService) {}

  async lookup(ids: string[], db: Prisma.TransactionClient = this.db): Promise<StockView[]> {
    if (!ids.length) return [];
    return db.$queryRaw<StockView[]>`
      WITH wanted AS (
        SELECT DISTINCT unnest(ARRAY[${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))}]) AS "productId"
      ), held AS (
        SELECT line."productId", sum(line.quantity)::int AS reserved
        FROM "Checkout" AS checkout
        LEFT JOIN "SharedCharge" AS shared ON shared.id = checkout.id
        CROSS JOIN LATERAL jsonb_to_recordset(checkout.snapshot->'items')
          AS line("productId" uuid, quantity integer)
        JOIN wanted ON wanted."productId" = line."productId"
        WHERE shared.status = 'OPEN'
          OR (shared.id IS NULL AND checkout.status = 'PENDING' AND checkout."expiresAt" > statement_timestamp())
        GROUP BY line."productId"
      )
      SELECT wanted."productId", stock.quantity, coalesce(held.reserved, 0) AS reserved,
        CASE WHEN stock.quantity IS NOT NULL THEN greatest(stock.quantity - coalesce(held.reserved, 0), 0) END AS "availableQuantity",
        coalesce(stock.version, 0) AS version
      FROM wanted
      LEFT JOIN "ProductStock" AS stock USING ("productId")
      LEFT JOIN held USING ("productId")
    `;
  }

  // Both checkouts and changes to stock lock the same product rows in UUID order.
  async lock(tx: Prisma.TransactionClient, lines: { productId: string }[]): Promise<void> {
    const ids = [...new Set(lines.map(line => line.productId))].sort();
    if (!ids.length) return;
    await tx.$executeRaw`
      INSERT INTO "ProductStock" ("productId")
      VALUES ${Prisma.join(ids.map(id => Prisma.sql`(${id}::uuid)`))}
      ON CONFLICT DO NOTHING
    `;
    await tx.$queryRaw`
      SELECT "productId" FROM "ProductStock"
      WHERE "productId" IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})
      ORDER BY "productId" FOR UPDATE
    `;
  }

  async check(lines: StockLine[], db: Prisma.TransactionClient = this.db): Promise<void> {
    const stock = new Map((await this.lookup(lines.map(line => line.productId), db)).map(row => [row.productId, row]));
    for (const line of lines) {
      const available = stock.get(line.productId)?.availableQuantity;
      if (available !== null && available !== undefined && available < line.quantity) {
        throw new ConflictException({
          code: 'PRODUCT_OUT_OF_STOCK',
          message: available === 0
            ? (line.name ?? 'El producto') + ' está agotado. Actualiza tu carrito.'
            : 'Quedan ' + available + ' porciones de ' + (line.name ?? 'este producto') + '. Ajusta la cantidad.',
        });
      }
    }
  }

  async set(productId: string, quantity: number, version: number): Promise<StockView> {
    return this.db.$transaction(async tx => {
      await this.lock(tx, [{ productId }]);
      const [before] = await this.lookup([productId], tx);
      if (!before || before.version !== version) throw new ConflictException('La cantidad cambió. Actualiza los productos e inténtalo de nuevo.');
      if (quantity < before.reserved) throw new BadRequestException('Hay ' + before.reserved + ' porciones reservadas. Ingresa al menos esa cantidad.');
      await tx.productStock.update({ where: { productId }, data: { quantity, version: { increment: 1 } } });
      return (await this.lookup([productId], tx))[0]!;
    });
  }

  // A confirmed order consumes the stock already held by its checkout.
  async consume(tx: Prisma.TransactionClient, lines: StockLine[]): Promise<void> {
    const stock = await tx.productStock.findMany({
      where: { productId: { in: lines.map(line => line.productId) }, quantity: { not: null } },
      select: { productId: true, quantity: true },
    });
    for (const item of stock) {
      const line = lines.find(line => line.productId === item.productId)!;
      if (item.quantity! < line.quantity) throw new ConflictException('Las existencias cambiaron. Consulta al personal antes de confirmar el pago.');
      await tx.productStock.update({
        where: { productId: item.productId },
        data: { quantity: { decrement: line.quantity }, version: { increment: 1 } },
      });
    }
  }
}
