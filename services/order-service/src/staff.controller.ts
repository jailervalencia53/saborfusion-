import { Controller, Get, Header, Headers, Param, ParseUUIDPipe, Patch, Query, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsOptional, IsUUID } from 'class-validator';
import { createHash, timingSafeEqual } from 'node:crypto';
import { OrdersService } from './orders.service';
import { PrismaService } from './prisma.service';
import {documentSummary} from './billing/billing.service';

class StaffOrdersQuery {
  @IsUUID() tableId!: string;
  @IsOptional() @IsUUID() after?: string;
}

@Controller('internal/staff/orders')
export class StaffOrdersController {
  constructor(private readonly orders: OrdersService, private readonly db: PrismaService, private readonly config: ConfigService) {}

  private authorize(header?: string) {
    const key = this.config.get<string>('ORDER_STAFF_SERVICE_KEY');
    const hash = (value: string) => createHash('sha256').update(value).digest();
    if (!key || !header?.startsWith('Bearer ') || header.length > 256 || !timingSafeEqual(hash(key), hash(header.slice(7)))) {
      throw new UnauthorizedException();
    }
  }

  @Get() @Header('Cache-Control', 'no-store')
  async list(@Query() query: StaffOrdersQuery, @Headers('authorization') header?: string) {
    this.authorize(header);
    const orders = await this.db.order.findMany({
      where: { tableId: query.tableId, fulfillment: 'DINE_IN', ...(query.after ? {id: {gt: query.after}} : {}) },
      select: { id: true, diningSessionId: true, status: true, notes: true, createdAt: true,totalCents:true,
        items: { select: { productId: true, name: true, quantity: true, notes: true } },
        documents:{select:{document:true}},
        checkout:{select:{status:true,method:true,settledMethod:true,totalCents:true,paidAt:true,sharedCharge:{select:{units:{select:{allocations:{select:{amountCents:true,part:{select:{status:true,method:true,paidAt:true}}}}}}}}}} },
      orderBy: { id: 'asc' }, take: 100,
    });
    return { data: orders.map(({checkout,documents,totalCents,...order})=>{
      const parts=checkout?.sharedCharge?.units.flatMap(unit=>unit.allocations).filter(a=>a.part.status==='PAID')??[];
      const payments=checkout?.sharedCharge?parts.map(a=>({method:a.part.method??'UNKNOWN',amountCents:a.amountCents.toString(),paidAt:a.part.paidAt})):checkout?.status==='PAID'?[{method:checkout.settledMethod??checkout.method,amountCents:checkout.totalCents.toString(),paidAt:checkout.paidAt}]:[];
      const methods=[...new Set(payments.map(p=>p.method))];
      return {...order,totalCents:totalCents.toString(),paidCents:payments.reduce((sum,p)=>sum+BigInt(p.amountCents),0n).toString(),payments:methods.map(method=>({method,amountCents:payments.filter(p=>p.method===method).reduce((sum,p)=>sum+BigInt(p.amountCents),0n).toString()})),documents:documents.map(link=>documentSummary(link.document))};
    }), next: orders.length === 100 ? orders.at(-1)!.id : null };
  }

  @Patch(':id/deliver') @Header('Cache-Control', 'no-store')
  async deliver(@Param('id', new ParseUUIDPipe()) id: string, @Headers('authorization') header?: string) {
    this.authorize(header);
    await this.orders.changeStatus(id, 'DELIVERED', 'delivery', 'DINE_IN');
    return {ok: true};
  }
}

