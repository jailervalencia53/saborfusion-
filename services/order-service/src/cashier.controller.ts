import { settlementMethods, type SettlementMethod } from './payment-methods';
import { BadRequestException, ConflictException, Body, CanActivate, Controller, ExecutionContext, Get, Header, Headers, Injectable, Param, ParseUUIDPipe, Post, Query, Res, UnauthorizedException, UseGuards, UseFilters } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn, IsInt, IsOptional, Max, Min, isUUID } from 'class-validator';
import { createHash, timingSafeEqual } from 'node:crypto';
import { PrismaService } from './prisma.service';
import { CheckoutService } from './checkout.service';
import { AccountsService } from './accounts/accounts.service';
import { OrdersService } from './orders.service';
import { BillingService } from './billing/billing.service';
import { BillingPdf } from './billing/pdf.service';
import { DocumentQuery, PdfQuery } from './billing/contracts';
import { sendPdf } from './billing/billing.controller';
import { BillingPersistenceFilter } from './billing/persistence.filter';

export class SettlementDto {
  @IsIn(settlementMethods) method!: SettlementMethod;
  @IsOptional() @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) receivedCents?: number;
}
@Injectable()
export class CashierInternalGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(context: ExecutionContext) {
    const header = context.switchToHttp().getRequest<{headers:Record<string,string>}>().headers;
    const expected = this.config.get<string>('CASHIER_ORDER_SERVICE_KEY');
    const token = header.authorization?.startsWith('Bearer ') ? header.authorization.slice(7) : '';
    const hash = (value:string) => createHash('sha256').update(value).digest();
    if(!expected || token.length>128 || !timingSafeEqual(hash(token),hash(expected)) || !/^cashier:[a-f0-9]{64}$/.test(header['x-cashier-actor'] || '')) throw new UnauthorizedException();
    return true;
  }
}
@Controller('internal/cashier') @UseGuards(CashierInternalGuard) @UseFilters(BillingPersistenceFilter)
export class CashierOrdersController {
  constructor(private readonly db: PrismaService, private readonly checkouts: CheckoutService, private readonly accounts: AccountsService,
    private readonly orders: OrdersService, private readonly billing: BillingService, private readonly pdf: BillingPdf) {}

  @Get('tables/:tableId/visits/:visitId') @Header('Cache-Control','no-store')
  async table(@Param('tableId',new ParseUUIDPipe()) tableId:string,@Param('visitId',new ParseUUIDPipe()) visitId:string) {
    const account=await this.accounts.staff(tableId,visitId);
    const [checkouts,orders]=await Promise.all([
      this.db.checkout.findMany({where:{tableId,diningSessionId:visitId},include:{sharedCharge:true},orderBy:{createdAt:'asc'}}),
      this.db.order.findMany({where:{tableId,diningSessionId:visitId},include:{items:true,checkout:true},orderBy:{createdAt:'asc'}}),
    ]);
    const now=new Date();
    const pending=checkouts.filter(c=>!c.sharedCharge&&c.status==='PENDING'&&c.expiresAt>now).map(c=>{
      const snapshot=c.snapshot as unknown as {items:{name:string;quantity:number;notes:string}[];notes:string};
      return {id:c.id,kind:'CHECKOUT',tableId,tableNumber:c.tableNumber,sessionId:visitId,totalCents:c.totalCents.toString(),method:c.method,status:c.status,createdAt:c.createdAt,expiresAt:c.expiresAt,items:snapshot.items.map(i=>({name:i.name,quantity:i.quantity,notes:i.notes})),notes:snapshot.notes};
    });
    const parts=await this.db.sharedPart.findMany({where:{sessionId:visitId,status:'RESERVED',ownerGrantId:{not:null},expiresAt:{gt:now}},include:{allocations:{include:{unit:{select:{name:true}}}}},orderBy:{createdAt:'asc'}});
    const paidMethods=[...new Set([...checkouts.filter(c=>!c.sharedCharge&&c.status==='PAID').map(c=>c.settledMethod??c.method),...account.parts.filter(p=>p.status==='PAID'&&p.method).map(p=>p.method!)])];
    return {account,paidMethods,pending:[...pending,...parts.map(p=>({id:p.id,kind:'PART',tableId,tableNumber:account.tableNumber,sessionId:visitId,totalCents:p.amountCents.toString(),method:p.method,status:p.status,createdAt:p.createdAt,expiresAt:p.expiresAt,notes:'Pago de una cuenta dividida',items:p.allocations.map(a=>({name:a.unit.name,quantity:1,notes:''}))}))],
      orders:orders.map(o=>({id:o.id,status:o.status,fulfillment:o.fulfillment,tableNumber:o.tableNumber,createdAt:o.createdAt,notes:o.notes,totalCents:o.totalCents.toString(),paid:o.checkout?.status==='PAID',items:o.items.map(i=>({name:i.name,quantity:i.quantity,notes:i.notes}))}))};
  }
  @Post(':kind/:id/settle') @Header('Cache-Control','no-store')
  settle(@Param('kind') kind:string,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:SettlementDto,@Headers('idempotency-key') key?:string,@Headers('x-cashier-actor') actor?:string) {
    if(!isUUID(key)||!['checkouts','parts'].includes(kind))throw new BadRequestException('Operación o clave de reintento no válida.');
    if(body.method!=='CASH'&&body.receivedCents!==undefined)throw new BadRequestException('El dinero recibido solo corresponde a efectivo.');
    return kind==='checkouts'?this.checkouts.cashierPay(id,body):this.accounts.pay(id,undefined,key!,actor!,body);
  }
  @Post('orders/:id/deliver') @Header('Cache-Control','no-store')
  async deliver(@Param('id',new ParseUUIDPipe()) id:string){if(!await this.db.checkout.findFirst({where:{orderId:id,status:'PAID'}}))throw new ConflictException('El pedido no tiene un pago confirmado.');await this.orders.changeStatus(id,'DELIVERED','delivery',undefined,true);return {ok:true};}
  @Get('documents') @Header('Cache-Control','no-store') list(@Query() query:DocumentQuery){return this.billing.adminList(query);}
  @Get('documents/:id') @Header('Cache-Control','no-store') async document(@Param('id',new ParseUUIDPipe()) id:string){return this.billing.detail(await this.billing.adminGet(id),true);}
  @Get('documents/:id/pdf') async documentPdf(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PdfQuery,@Res() response:{setHeader:(k:string,v:string)=>void;send:(data:Buffer)=>void}){return sendPdf(this.pdf,await this.billing.adminGet(id),query,response);}
}
