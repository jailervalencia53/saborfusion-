import { Body, Controller, Header, Headers, HttpCode, Injectable, Param, ParseUUIDPipe, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn, Matches } from 'class-validator';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { AdminGuard } from './admin.guard';
import { PrismaService } from './prisma.service';
import { hashQrToken, newQrToken } from './security';

export class IssueGrantDto { @IsIn(['DINE_IN','TAKEAWAY']) fulfillment!: 'DINE_IN' | 'TAKEAWAY'; }
class CheckGrantDto { @Matches(/^[0-9a-f]{64}$/) token!: string; @IsIn(['CREATE','READ']) intent!: 'CREATE' | 'READ'; }
@Injectable()
export class OrderingAccess {
  constructor(private readonly prisma: PrismaService) {}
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
    const now=new Date();
    if(!grant||grant.revokedAt||grant.expiresAt<=now||!grant.session.table.active) throw new UnauthorizedException('Autorización vencida o revocada');
    if(intent==='CREATE'&&(grant.session.status!=='OPEN'||grant.session.expiresAt<=now||grant.session.table.status!=='OCCUPIED')) throw new UnauthorizedException('La sesión de consumo no está abierta');
    return {grantId:grant.id,diningSessionId:grant.diningSessionId,tableId:grant.session.tableId,tableNumber:grant.session.table.number,fulfillment:grant.fulfillment,expiresAt:grant.expiresAt};
  }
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
  @Post('validate') @HttpCode(200) @Header('Cache-Control','no-store')
  validate(@Headers('authorization') header:string|undefined,@Body() body:CheckGrantDto){
    const key=this.config.get<string>('TABLE_ORDER_SERVICE_KEY');
    if(!key||!header?.startsWith('Bearer '))throw new UnauthorizedException();
    const actual=Buffer.from(hashQrToken(header.slice(7)));const expected=Buffer.from(hashQrToken(key));
    if(!timingSafeEqual(actual,expected))throw new UnauthorizedException();
    return this.access.validate(body.token,body.intent);
  }
}
