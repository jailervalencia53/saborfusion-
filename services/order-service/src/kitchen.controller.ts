import { Body, CanActivate, ConflictException, Controller, ExecutionContext, Get, Header, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Query, UnauthorizedException, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn, IsInt, IsOptional, IsUUID, Min } from 'class-validator';
import { createHash, timingSafeEqual } from 'node:crypto';
interface Request {headers:{authorization?:string};ip?:string}
import { PrismaService } from './prisma.service';
import { orderInclude, recordReady, serialize } from './orders.service';
import { recordTrackingChange } from './tracking-event';
@Injectable()
export class KitchenInternalGuard implements CanActivate {
  constructor(private readonly config:ConfigService){}
  canActivate(context:ExecutionContext){
    const header=context.switchToHttp().getRequest<Request>().headers.authorization;
    const expected=this.config.get<string>('ORDER_KITCHEN_SERVICE_KEY');
    if(!expected||!header?.startsWith('Bearer ')||header.length>256||!timingSafeEqual(createHash('sha256').update(expected).digest(),createHash('sha256').update(header.slice(7)).digest()))throw new UnauthorizedException();
    return true;
  }
}
class CursorDto { @IsOptional() @IsUUID() after?:string; }
class KitchenStatusDto { @IsIn(['PREPARING','READY']) status!: 'PREPARING'|'READY'; @IsInt() @Min(0) expectedVersion!:number; }
@Controller('internal/kitchen/orders') @UseGuards(KitchenInternalGuard)
export class KitchenOrdersController {
  constructor(private readonly prisma:PrismaService){}
  @Get() @Header('Cache-Control','no-store') async list(@Query() query:CursorDto){
    const orders=await this.prisma.order.findMany({where:query.after?{id:{gt:query.after}}:{},orderBy:{id:'asc'},take:100,include:orderInclude});
    return {data:serialize(orders),next:orders.length===100?orders.at(-1)!.id:null};
  }
  @Get(':id') @Header('Cache-Control','no-store') async get(@Param('id',new ParseUUIDPipe()) id:string){
    const order=await this.prisma.order.findUnique({where:{id},include:orderInclude});if(!order)throw new NotFoundException();return serialize(order);
  }
  @Patch(':id/status') @Header('Cache-Control','no-store') async status(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:KitchenStatusDto){
    return this.prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT "id" FROM "Order" WHERE "id"=${id}::uuid FOR UPDATE`;
      const order=await tx.order.findUnique({where:{id},include:orderInclude});if(!order)throw new NotFoundException();
      // Repeating a confirmed command is harmless. Never move an order backwards.
      if(order.status===body.status)return serialize(order);
      const allowed=body.status==='PREPARING'?['PENDING','ACCEPTED']:['PREPARING'];
      if(order.version!==body.expectedVersion||!allowed.includes(order.status))throw new ConflictException({message:'El pedido cambió; sincroniza antes de continuar',current:serialize(order)});
      // Starting preparation also accepts a pending order, atomically in its owning database.
      const updated = await tx.order.update({where:{id},data:{status:body.status,version:{increment:1}},include:orderInclude});
      if (updated.status === 'READY') await recordReady(tx, updated);
      await recordTrackingChange(tx,updated);
      return serialize(updated);
    });
  }
}
