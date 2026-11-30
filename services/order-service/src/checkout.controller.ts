import { CheckoutMethod } from './generated/prisma/client';
import { BadRequestException, Body, Controller, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post, Query, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsEnum, IsInt, IsOptional, IsUUID, Max, Min, isUUID,ValidateNested } from 'class-validator';
import {Type} from 'class-transformer';
import {IssueDocumentDto} from './billing/contracts';
import { createHash, timingSafeEqual } from 'node:crypto';
import { CreateOrderDto } from './dto';
import { CheckoutService } from './checkout.service';
class NewCheckoutDto extends CreateOrderDto { @IsEnum(CheckoutMethod) method!:CheckoutMethod; @IsOptional() @ValidateNested() @Type(()=>IssueDocumentDto) receipt?:IssueDocumentDto; }
class CashDto { @IsInt() @Min(1) @Max(Number.MAX_SAFE_INTEGER) receivedCents!:number; }
class TableQuery { @IsUUID() tableId!:string; @IsOptional() @IsUUID() after?:string; }
const token=(value?:string)=>{if(!value?.startsWith('Bearer ')||value.length>256)throw new UnauthorizedException();return value.slice(7);};
@Controller('orders/checkouts')
export class CheckoutController {
  constructor(private readonly checkouts:CheckoutService){}
  @Post() @Header('Cache-Control','no-store')
  create(@Body() body:NewCheckoutDto,@Headers('authorization') auth?:string,@Headers('idempotency-key') key?:string){
    if(!isUUID(key))throw new BadRequestException('Idempotency-Key debe ser UUID');
    return this.checkouts.create(body,token(auth),key!);
  }
  @Get(':id') @Header('Cache-Control','no-store')
  get(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.checkouts.get(id,token(auth));}
  @Post(':id/demo-pay') @HttpCode(200) @Header('Cache-Control','no-store')
  pay(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.checkouts.demoPay(id,token(auth));}
  @Post(':id/cancel') @HttpCode(200) @Header('Cache-Control','no-store')
  cancel(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.checkouts.cancel(id,token(auth));}
}
@Controller('internal/staff')
export class StaffCheckoutController {
  constructor(private readonly checkouts:CheckoutService,private readonly config:ConfigService){}
  private authorize(header?:string){
    const key=this.config.get<string>('ORDER_STAFF_SERVICE_KEY');const hash=(value:string)=>createHash('sha256').update(value).digest();
    if(!key||!header?.startsWith('Bearer ')||header.length>256||!timingSafeEqual(hash(key),hash(header.slice(7))))throw new UnauthorizedException();
  }
  @Get('checkouts') @Header('Cache-Control','no-store')
  list(@Query() query:TableQuery,@Headers('authorization') auth?:string){this.authorize(auth);return this.checkouts.pending(query.tableId,query.after);}
  @Post('checkouts/:id/confirm-cash') @HttpCode(200) @Header('Cache-Control','no-store')
  cash(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:CashDto,@Headers('authorization') auth?:string){this.authorize(auth);return this.checkouts.pay(id,'CASH',undefined,body.receivedCents);}
  @Post('tables/:tableId/sessions/:sessionId/close-check') @HttpCode(200)
  close(@Param('tableId',new ParseUUIDPipe()) tableId:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Headers('authorization') auth?:string){this.authorize(auth);return this.checkouts.closeGate(tableId,sessionId);}
}
