import { Body, ConflictException, Controller, Header, Headers, HttpCode, HttpException, Injectable, Param, ParseUUIDPipe, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn, IsUUID, Matches } from 'class-validator';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { AdminGuard } from './admin.guard';
import { PrismaService } from './prisma.service';
import { hashQrToken, newQrToken } from './security';
import type { Prisma } from './generated/prisma/client';
type GrantWithSession=Prisma.OrderingGrantGetPayload<{include:{session:{include:{table:true}}}}>;

export class IssueGrantDto { @IsIn(['DINE_IN','TAKEAWAY']) fulfillment!: 'DINE_IN' | 'TAKEAWAY'; }
class CheckGrantDto { @Matches(/^[0-9a-f]{64}$/) token!: string; @IsIn(['CREATE','READ']) intent!: 'CREATE' | 'READ'; }
class CheckGrantIdDto { @IsUUID() grantId!:string; @IsIn(['CREATE','READ']) intent!:'CREATE'|'READ'; }
class QrCustomerDto { @Matches(/^[0-9a-f]{64}$/) qrToken!:string; @Matches(/^[0-9a-f]{64}$/) clientToken!:string; }
@Injectable()
export class OrderingAccess {
  private readonly attempts=new Map<string,{count:number;until:number}>();
  constructor(private readonly prisma: PrismaService,private readonly config:ConfigService) {}
  async join(qrToken:string,clientToken:string){
    const sourceQrHash=hashQrToken(qrToken),tokenHash=hashQrToken(clientToken);
    return this.prisma.$transaction(async tx=>{
      const found=await tx.table.findUnique({where:{qrTokenHash:sourceQrHash}});
      if(!found)throw new UnauthorizedException('El QR no está disponible');
      await tx.$queryRaw`SELECT "id" FROM "Table" WHERE "id"=${found.id}::uuid FOR UPDATE`;
      const table=await tx.table.findUniqueOrThrow({where:{id:found.id}});
      if(!table.active||!table.qrActive||table.status==='OUT_OF_SERVICE'||table.qrTokenHash!==sourceQrHash)throw new ConflictException('El QR está apagado. Administración debe encenderlo para recibir clientes.');
      const existing=await tx.orderingGrant.findUnique({where:{tokenHash}});
      // A closed visit's credential must never reopen a table during background refreshes.
      if(existing){const previous=await tx.diningSession.findUnique({where:{id:existing.diningSessionId}});if(!previous||previous.tableId!==table.id||previous.status!=='OPEN'||previous.expiresAt<=new Date())throw new ConflictException('Tu visita terminó. Escanea el QR y vuelve a vincular una nueva visita.');}
      await tx.diningSession.updateMany({where:{tableId:table.id,status:'OPEN',expiresAt:{lte:new Date()}},data:{status:'EXPIRED',closedAt:new Date()}});
      let session=await tx.diningSession.findFirst({where:{tableId:table.id,status:'OPEN'}});
      if(!session){const openedAt=new Date();session=await tx.diningSession.create({data:{id:randomUUID(),tableId:table.id,openedAt,expiresAt:new Date(openedAt.getTime()+this.config.getOrThrow<number>('DINING_SESSION_TTL_MINUTES')*60000)}});await tx.table.update({where:{id:table.id},data:{status:'OCCUPIED'}});}
      if(existing&&(existing.diningSessionId!==session.id||existing.sourceQrHash!==sourceQrHash||existing.revokedAt||existing.expiresAt<=new Date()))throw new ConflictException('La autorización corresponde a otra visita o fue revocada. Vuelve a identificar la mesa');
      if(!existing){
        const now=Date.now();
        for(const [key,value] of this.attempts)if(value.until<=now)this.attempts.delete(key);
        const limit=this.attempts.get(sourceQrHash)??{count:0,until:now+60_000};
        if(limit.count>=30)throw new HttpException('Demasiadas conexiones nuevas para esta mesa. Espera un minuto.',429);
        limit.count++;this.attempts.set(sourceQrHash,limit);
      }
      const grant=existing??await tx.orderingGrant.create({data:{id:randomUUID(),diningSessionId:session.id,tokenHash,sourceQrHash,fulfillment:'DINE_IN',expiresAt:session.expiresAt}});
      return {grantId:grant.id,expiresAt:grant.expiresAt,tableNumber:table.number,fulfillment:grant.fulfillment};
    });
  }
  async issue(tableId: string, sessionId: string, mode: IssueGrantDto['fulfillment']) {
    const token = newQrToken();
    const grant = await this.prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT "id" FROM "Table" WHERE "id"=${tableId}::uuid FOR UPDATE`;
      const session = await tx.diningSession.findFirst({ where: { id: sessionId, tableId, status:'OPEN', expiresAt:{gt:new Date()}, table:{active:true,status:'OCCUPIED'} } });
      if (!session) throw new UnauthorizedException('La sesión debe estar abierta');
      return tx.orderingGrant.create({data:{id:randomUUID(),diningSessionId:session.id,tokenHash:hashQrToken(token),fulfillment:mode,expiresAt:session.expiresAt}});
    });
    return { token, grantId:grant.id, expiresAt:grant.expiresAt, fulfillment:grant.fulfillment };
  }
  async validate(token:string,intent:'CREATE'|'READ') {
    const grant=await this.prisma.orderingGrant.findUnique({where:{tokenHash:hashQrToken(token)},include:{session:{include:{table:true}}}});
    return this.checked(grant,intent);
  }
  async validateId(grantId:string,intent:'CREATE'|'READ'){
    const grant=await this.prisma.orderingGrant.findUnique({where:{id:grantId},include:{session:{include:{table:true}}}});
    return this.checked(grant,intent);
  }
  private checked(grant:GrantWithSession|null,intent:'CREATE'|'READ'){
    const now=new Date();
    if(!grant||grant.revokedAt||grant.expiresAt<=now||!grant.session.table.active||(grant.sourceQrHash&&grant.sourceQrHash!==grant.session.table.qrTokenHash)) throw new UnauthorizedException('Autorización vencida o revocada');
    if(intent==='CREATE'&&(!grant.session.table.qrActive||grant.session.status!=='OPEN'||grant.session.expiresAt<=now||grant.session.table.status!=='OCCUPIED')) throw new UnauthorizedException('La sesión de consumo no está abierta o el QR está apagado');
    return {grantId:grant.id,diningSessionId:grant.diningSessionId,tableId:grant.session.tableId,tableNumber:grant.session.table.number,fulfillment:grant.fulfillment,expiresAt:grant.expiresAt};
  }
}
@Controller('public/qr')
export class QrCustomerController {
  constructor(private readonly access:OrderingAccess){}
  @Post('customer-session') @HttpCode(200) @Header('Cache-Control','no-store')
  join(@Body() body:QrCustomerDto){return this.access.join(body.qrToken,body.clientToken);}
}
@Controller('admin/tables') @UseGuards(AdminGuard)
export class OrderingAdminController {
  constructor(private readonly access:OrderingAccess,private readonly prisma:PrismaService){}
  @Post(':tableId/sessions/:sessionId/grants') @Header('Cache-Control','no-store')
  issue(@Param('tableId',new ParseUUIDPipe()) tableId:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Body() body:IssueGrantDto){return this.access.issue(tableId,sessionId,body.fulfillment);}
  @Post(':tableId/sessions/:sessionId/grants/revoke') @HttpCode(200)
  async revoke(@Param('tableId',new ParseUUIDPipe()) tableId:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string){
    await this.prisma.orderingGrant.updateMany({where:{diningSessionId:sessionId,session:{tableId}},data:{revokedAt:new Date()}});return {revoked:true};
  }
}
@Controller('internal/ordering')
export class OrderingInternalController {
  constructor(private readonly access:OrderingAccess,private readonly config:ConfigService){}
  @Post('validate-grant') @HttpCode(200) @Header('Cache-Control','no-store')
  validateId(@Headers('authorization') header:string|undefined,@Body() body:CheckGrantIdDto){this.authorize(header);return this.access.validateId(body.grantId,body.intent);}
  private authorize(header:string|undefined){
    const key=this.config.get<string>('TABLE_ORDER_SERVICE_KEY');
    if(!key||!header?.startsWith('Bearer ')||header.length>256||!timingSafeEqual(Buffer.from(hashQrToken(header.slice(7))),Buffer.from(hashQrToken(key))))throw new UnauthorizedException();
  }
  @Post('validate') @HttpCode(200) @Header('Cache-Control','no-store')
  validate(@Headers('authorization') header:string|undefined,@Body() body:CheckGrantDto){
    this.authorize(header);
    return this.access.validate(body.token,body.intent);
  }
}
