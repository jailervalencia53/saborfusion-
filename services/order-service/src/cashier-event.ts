import type { SettlementMethod } from './payment-methods';
import { randomUUID } from 'node:crypto';
import type { Prisma } from './generated/prisma/client';
export async function cashierChanged(tx: Prisma.TransactionClient, aggregateId: string) {
  const eventId = randomUUID();
  await tx.outboxEvent.create({ data: { id: eventId, orderId: aggregateId, type: 'cashier.changed',
    payload: { eventId, type: 'cashier.changed', version: 1, occurredAt: new Date().toISOString() } } });
}
export interface CashierSettlement { method: SettlementMethod; receivedCents?: number; }
