import { BadRequestException, ConflictException, Injectable, NotFoundException,ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID,createCipheriv,createDecipheriv,randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { Prisma, type Table } from './generated/prisma/client';
import { PrismaService } from './prisma.service';
import { QrService } from './qr.service';
import { CreateTableDto, UpdateTableDto } from './dto';
import { hashQrToken, newQrToken, tableLabel } from './security';

const safeTable = (table: Table) => ({ id: table.id, number: table.number, label: tableLabel(table.number), capacity: table.capacity, status: table.status, active: table.active, qrEnabled: table.qrTokenHash !== null, qrActive:table.qrTokenHash!==null&&table.qrActive, createdAt: table.createdAt, updatedAt: table.updatedAt });

@Injectable()
export class TableService {
  constructor(private readonly prisma: PrismaService, private readonly config: ConfigService, private readonly qr: QrService) {}
  private seal(url:string){const key=this.config.get<string>('TABLE_QR_STORAGE_KEY','');if(!key)return null;const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);const encrypted=Buffer.concat([cipher.update(url,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),encrypted]).toString('base64');}
  private unseal(value:string){const key=this.config.get<string>('TABLE_QR_STORAGE_KEY','');if(!key)throw new ServiceUnavailableException('Archivo QR no configurado.');const bytes=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),bytes.subarray(0,12));cipher.setAuthTag(bytes.subarray(12,28));return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');}
  async importQr(id:string,urlText:string){let url:URL,token:string|null;try{url=new URL(urlText);token=new URLSearchParams(url.hash.slice(1)).get('qr');if(!['http:','https:'].includes(url.protocol)||url.username||url.password||!token||!/^[0-9a-f]{64}$/.test(token))throw Error();}catch{throw new BadRequestException('Archivo QR inválido.');}
    const archive=this.seal(url.toString());if(!archive)throw new ServiceUnavailableException('Archivo QR no configurado.');
    return this.prisma.$transaction(async tx=>{const table=await this.lock(tx,id);if(!table.active||table.qrTokenHash!==hashQrToken(token!))throw new ConflictException('La exportación no corresponde al QR activo de esta mesa.');await tx.table.update({where:{id},data:{qrArchive:archive}});return {imported:true,tableNumber:table.number};});
  }
  async exportedQr(id:string,full=false){
    const table=await this.prisma.table.findUnique({where:{id}});
    if(!table?.active||!table.qrTokenHash||!table.qrArchive)throw new NotFoundException('Esta mesa no tiene un QR oficial archivado y activo.');
    let url:URL;
    try{url=new URL(this.unseal(table.qrArchive));}catch{throw new ServiceUnavailableException('No se pudo abrir el archivo QR.');}
    const token=new URLSearchParams(url.hash.slice(1)).get('qr');
    if(!token||hashQrToken(token)!==table.qrTokenHash)throw new NotFoundException('Este QR fue eliminado o reemplazado.');
    if(full){url.hash='';return this.qr.render(table.number,token,url.toString());}
    const href=url.toString();
    const png=await QRCode.toBuffer(href,{width:256,margin:4,errorCorrectionLevel:'M',color:{dark:'#4A2C1D',light:'#FFFFFF'}});
    return {tableNumber:table.number,url:href,pngBase64:png.toString('base64')};
  }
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
  async adminList(){
    const tables=await this.prisma.table.findMany({orderBy:{number:'asc'},include:{sessions:{orderBy:{openedAt:'desc'},take:10}}});
    return {data:tables.map(({sessions,...table})=>({...safeTable(table),sessions}))};
  }
  get(id: string, expire = true) {
    return this.prisma.$transaction(async tx => {
      const locked=await this.lock(tx,id);
      const table = expire ? await this.expire(tx,locked) : locked;
      const sessions = await tx.diningSession.findMany({ where: { tableId: id }, orderBy: [{ openedAt: 'desc' }, { id: 'desc' }], take: 10 });
      return { ...safeTable(table), sessions };
    });
  }
  async create(data: CreateTableDto) { return safeTable(await this.prisma.table.create({ data: { ...data, id: randomUUID() } })); }
  update(id: string, data: UpdateTableDto) {
    return this.prisma.$transaction(async tx => {
      const table = await this.lock(tx, id);
      if (data.status && table.status === 'OCCUPIED' && data.active !== false) throw new ConflictException('Cierra la sesión antes de cambiar el estado');
      const renumbered = data.number !== undefined && data.number !== table.number;
      const invalidate = data.active === false || renumbered;
      const visit=await tx.diningSession.findFirst({where:{tableId:id,status:'OPEN'}});
      if(visit&&(invalidate||data.status||data.capacity!==undefined&&data.capacity<(visit.guestCount??1)))throw new ConflictException('La mesa tiene una visita abierta. Gestiona su cierre desde el panel del mozo antes de esta operación.');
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
      if(await tx.diningSession.findFirst({where:{tableId:id,status:'OPEN'}}))throw new ConflictException('Cierra la visita desde el panel del mozo antes de cambiar el QR.');
      await tx.diningSession.updateMany({ where: { tableId: id, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
      await tx.table.update({ where: { id }, data: { qrTokenHash: hashQrToken(token), qrActive:true, status: 'AVAILABLE',qrArchive:this.seal(files.url) } });
    });
    return files;
  }
  revokeQr(id: string) {
    return this.prisma.$transaction(async tx => {
      const table = await this.lock(tx, id);
      if(await tx.diningSession.findFirst({where:{tableId:id,status:'OPEN'}}))throw new ConflictException('Cierra la visita desde el panel del mozo antes de revocar el QR.');
      await tx.diningSession.updateMany({ where: { tableId: id, status: 'OPEN' }, data: { status: 'CLOSED', closedAt: new Date() } });
      return safeTable(await tx.table.update({ where: { id }, data: { qrTokenHash: null,qrArchive:null,qrActive:false, ...(table.status === 'OCCUPIED' ? { status: 'AVAILABLE' } : {}) } }));
    });
  }
  setQrActive(id:string,active:boolean){
    return this.prisma.$transaction(async tx=>{
      const table=await this.lock(tx,id);
      if(!table.active||!table.qrTokenHash||table.status==='OUT_OF_SERVICE')throw new ConflictException('La mesa no tiene un QR utilizable');
      if(!active&&await tx.diningSession.findFirst({where:{tableId:id,status:'OPEN'}}))throw new ConflictException('El mozo debe liberar la mesa antes de apagar su QR. Se conservan los pagos y pedidos pendientes.');
      return safeTable(await tx.table.update({where:{id},data:{qrActive:active}}));
    });
  }
  updateGuests(tableId:string,sessionId:string,guestCount:number){
    return this.prisma.$transaction(async tx=>{
      const table=await this.expire(tx,await this.lock(tx,tableId));
      if(!Number.isInteger(guestCount)||guestCount<1||guestCount>table.capacity)throw new ConflictException('La cantidad de personas supera la capacidad de esta mesa');
      const session=await tx.diningSession.findFirst({where:{id:sessionId,tableId,status:'OPEN'}});
      if(!session)throw new ConflictException('La visita de esta mesa ya no est\u00e1 abierta. Actualiza la vista.');
      return tx.diningSession.update({where:{id:sessionId},data:{guestCount}});
    });
  }
  openSession(id: string, guestCount?: number) {
    return this.prisma.$transaction(async tx => {
      const table = await this.expire(tx, await this.lock(tx, id));
      if(guestCount!==undefined&&(!table.qrActive||!table.qrTokenHash))throw new ConflictException('Administración debe encender el QR de esta mesa primero');
      if (!table.active || table.status !== 'AVAILABLE') throw new ConflictException('Mesa no disponible para abrir sesión');
      if (guestCount !== undefined && (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > table.capacity)) throw new ConflictException('La cantidad de personas supera la capacidad de esta mesa');
      const openedAt = new Date();
      const expiresAt = new Date(openedAt.getTime() + this.config.getOrThrow<number>('DINING_SESSION_TTL_MINUTES') * 60000);
      const session = await tx.diningSession.create({ data: { id: randomUUID(), tableId: id, openedAt, expiresAt, ...(guestCount !== undefined ? {guestCount} : {}) } });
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
      return { table: { number: table.number, label: tableLabel(table.number), capacity: table.capacity }, qrActive:table.qrActive, session: { status: session?.status ?? 'NONE', ...(session?.status === 'OPEN' ? { expiresAt: session.expiresAt } : {}) }, fulfillment: 'dine-in', orderingEnabled: false };
    });
  }
}
