import { isUUID } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
const validKey=(key:string)=>{if(!isUUID(key))throw new BadRequestException('Idempotency-Key debe ser UUID');return key;};
import { Body, Controller, Get, Header, Headers, Param, ParseUUIDPipe, Patch, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual, createHash } from 'node:crypto';
import { OrdersService } from './orders.service';
import { ChangeStatusDto, CreateOrderDto, QuoteDto } from './dto';
import { type Role } from './policy';
const token=(header:string|undefined)=>{if(!header?.startsWith('Bearer '))throw new UnauthorizedException('Introduce tu código de cliente');return header.slice(7);};
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders:OrdersService){}
  @Post('quote') @Header('Cache-Control','no-store') quote(@Body() body:QuoteDto,@Headers('authorization') auth?:string){return this.orders.quote(body,token(auth));}
  @Post() @Header('Cache-Control','no-store') create(@Body() body:CreateOrderDto,@Headers('authorization') auth:string|undefined,@Headers('idempotency-key') key:string){return this.orders.create(body,token(auth),validKey(key));}
  @Get(':id') @Header('Cache-Control','no-store') get(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.orders.get(id,token(auth));}
}
@Controller('admin/orders')
export class AdminOrdersController {
  constructor(private readonly orders:OrdersService,private readonly config:ConfigService){}
  @Patch(':id/status') change(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:ChangeStatusDto,@Headers('authorization') auth?:string){
    if(!this.config.get<boolean>('ORDER_ADMIN_ENABLED'))throw new UnauthorizedException();
    const actual=createHash('sha256').update(token(auth)).digest();
    const roles:Role[]=['manager','preparer','delivery'];
    const role=roles.find(value=>{const key=this.config.get<string>(`ORDER_${value.toUpperCase()}_API_KEY`);return key&&timingSafeEqual(actual,createHash('sha256').update(key).digest());});
    if(!role)throw new UnauthorizedException();return this.orders.changeStatus(id,body.status,role);
  }
}
