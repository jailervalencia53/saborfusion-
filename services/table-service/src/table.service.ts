import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { Prisma, type Table } from './generated/prisma/client';
import { PrismaService } from './prisma.service';
import { QrService } from './qr.service';
import { CreateTableDto, UpdateTableDto } from './dto';
import { hashQrToken, newQrToken, tableLabel } from './security';

const safeTable = (table: Table) => ({ id: table.id, number: table.number, label: tableLabel(table.number), capacity: table.capacity, status: table.status, active: table.active, qrEnabled: table.qrTokenHash !== null, createdAt: table.createdAt, updatedAt: table.updatedAt });

@Injectable()
export class TableService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService, private readonly qr: QrService) {}
  private async lock(tx: Prisma.TransactionClient, id: string): Promise<Table> {
    const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Table" WHERE "id"=${id}::uuid FOR UPDATE`;
    if (!rows.length) throw new NotFoundException('Mesa no encontrada');
    return tx.table.findUniqueOrThrow({ where: { id } });
  }
  private async expire(tx: Prisma.TransactionClient, table: Table): Promise<Table> {
    const now = new Date();
    const expired = await tx.diningSession.updateMany({ where: { tableId: table.id, status: 'OPEN', expiresAt: { lte: now } }, data: { status: 'EXPIRED', closedAt: now } });
    if (expired.count && table.status === 'OCCUPIED') return tx.table.update({ where: { id: table.id }, data: { status: 'AVAILABLE' } });
    return table;
  }
  async list() {
    const ids = await this.prisma.table.findMany({ select: { id: true }, orderBy: { number: 'asc' }, take: 999 });
    const data = [];
    for (const { id } of ids) data.push(await this.get(id));
    return { data };
  }
  get(id: string) {
    return this.prisma.$transaction(async tx => {
      const table = await this.expire(tx, await this.lock(tx, id));
      const sessions = await tx.diningSession.findMany({ where: { tableId: id }, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: 10 });
      return { ...safeTable(table), sessions };
    });
  }
  async create(data: CreateTableDto) { return safeTable(await this.prisma.table.create({ data: { ...data, id: randomUUID() } })); }
  update(id: string, data: UpdateTableDto) {
    return this.prisma.$transaction(async tx => {
      const table = await this.expire(tx, await this.lock(tx, id));
      if (data.status && table.status === 'OCCUPIED' && data.active !== false) throw new ConflictException('Cierra la sesión antes de cambiar el estado');
      const renumbered = data.number !== undefined && data.number !== table.number;
      const invalidate = data.active === false || renumbered;
      if (invalidate) await tx.diningSession.updateMany({ where: { tableId: id, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
      return safeTable(await tx.table.update({ where: { id }, data: { ...data, ...(renumbered ? { qrTokenHash: null } : {}), ...(invalidate && table.status === 'OCCUPIED' ? { status: data.status ?? 'AVAILABLE' } : {}) } }));
    });
  }
  async issueQr(id: string) {
    const token = newQrToken();
    // Preparar el archivo antes de revocar el QR previo: un fallo de PDF no lo invalida.
    const existing = await this.prisma.table.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Mesa no encontrada');
    const files = await this.qr.render(existing.number, token);
    await this.prisma.$transaction(async tx => {
      const table = await this.lock(tx, id);
      if (!table.active || table.status === 'OUT_OF_SERVICE' || table.number !== existing.number) throw new ConflictException('La mesa no permite emitir QR; actualiza la vista');
      await tx.diningSession.updateMany({ where: { tableId: id, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
      await tx.table.update({ where: { id }, data: { qrTokenHash: hashQrToken(token), status: 'AVAILABLE' } });
    });
    return files;
  }
  revokeQr(id: string) {
    return this.prisma.$transaction(async tx => {
      const table = await this.lock(tx, id);
      await tx.diningSession.updateMany({ where: { tableId: id, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
      return safeTable(await tx.table.update({ where: { id }, data: { qrTokenHash: null, ...(table.status === 'OCCUPIED' ? { status: 'AVAILABLE' } : {}) } }));
    });
  }
  openSession(id: string) {
    return this.prisma.$transaction(async tx => {
      const table = await this.expire(tx, await this.lock(tx, id));
      if (!table.active || table.status !== 'AVAILABLE') throw new ConflictException('Mesa no disponible para abrir sesión');
      const openedAt = new Date();
      const expiresAt = new Date(openedAt.getTime() + this.config.getOrThrow<number>('DINING_SESSION_TTL_MINUTES') * 60000);
      const session = await tx.diningSession.create({ data: { id: randomUUID(), tableId: id, openedAt, expiresAt } });
      await tx.table.update({ where: { id }, data: { status: 'OCCUPIED' } });
      return session;
    });
  }
  closeSession(tableId: string, sessionId: string) {
    return this.prisma.$transaction(async tx => {
      const table = await this.expire(tx, await this.lock(tx, tableId));
      const session = await tx.diningSession.findFirst({ where: { id: sessionId, tableId } });
      if (!session) throw new NotFoundException('Sesión no encontrada para esta mesa');
      if (session.status === 'OPEN') {
        await tx.diningSession.update({ where: { id: sessionId }, data: { status: 'CLOSED', closedAt: new Date() } });
        if (table.status === 'OCCUPIED') await tx.table.update({ where: { id: tableId }, data: { status: 'AVAILABLE' } });
      }
      return tx.diningSession.findUniqueOrThrow({ where: { id: sessionId } });
    });
  }
  async resolve(token: string) {
    const hash = hashQrToken(token);
    const found = await this.prisma.table.findUnique({ where: { qrTokenHash: hash }, select: { id: true } });
    if (!found) throw new NotFoundException('QR no disponible');
    return this.prisma.$transaction(async tx => {
      const table = await this.expire(tx, await this.lock(tx, found.id));
      if (!table.active || table.status === 'OUT_OF_SERVICE' || table.qrTokenHash !== hash) throw new NotFoundException('QR no disponible');
      const session = await tx.diningSession.findFirst({ where: { tableId: table.id }, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }] });
      return { table: { number: table.number, label: tableLabel(table.number), capacity: table.capacity }, session: { status: session?.status ?? 'NONE', ...(session?.status === 'OPEN' ? { expiresAt: session.expiresAt } : {}) }, fulfillment: 'dine-in', orderingEnabled: false };
    });
  }
}
