import { BadRequestException,Body,Controller,Get,Header,Headers,Param,ParseUUIDPipe,Post,UnauthorizedException,UseFilters } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash,timingSafeEqual } from 'node:crypto';
import { isUUID } from 'class-validator';
import { AccountsService } from './accounts.service';
import { EndPaymentDto,PlanDto,ReasonDto,ReserveDto } from './contracts';
import { BillingService } from '../billing/billing.service';
import { IssueDocumentDto } from '../billing/contracts';
import { BillingPersistenceFilter } from '../billing/persistence.filter';
function bearer(auth?:string){if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();return auth.slice(7);}
function key(value?:string){if(!value||!isUUID(value))throw new BadRequestException('Idempotency-Key debe ser UUID.');return value;}
@Controller('account') @UseFilters(BillingPersistenceFilter)
export class AccountController {
 constructor(private readonly accounts:AccountsService,private readonly billing:BillingService){}
 @Get() @Header('Cache-Control','no-store') get(@Headers('authorization') auth?:string){return this.accounts.client(bearer(auth));}
 @Post('selections/:id/share') share(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.accounts.publish(id,bearer(auth),key(idem));}
 @Post('selections/:id/cancel') cancelSelection(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:ReasonDto,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.accounts.cancelCharge(id,bearer(auth),key(idem),body.reason);}
 @Post('plans') plan(@Body() body:PlanDto,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.accounts.plan(body,bearer(auth),key(idem));}
 @Post('parts/:id/reserve') reserve(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:ReserveDto,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.accounts.reserve(id,body.method,bearer(auth),key(idem),body.receipt);}
 @Post('parts/:id/pay') pay(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.accounts.pay(id,bearer(auth),key(idem));}
 @Post('parts/:id/cancel') cancel(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:ReasonDto,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.accounts.cancel(id,bearer(auth),key(idem),body.reason);}
 @Get('parts/:id/documents') @Header('Cache-Control','no-store') documents(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.billing.sharedList(id,bearer(auth));}
 @Post('parts/:id/documents') issue(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:IssueDocumentDto,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.billing.issueShared(id,body,bearer(auth),key(idem));}
}
@Controller('internal/accounts') @UseFilters(BillingPersistenceFilter)
export class InternalAccountController {
 constructor(private readonly accounts:AccountsService,private readonly config:ConfigService){}
 private actor(role:'ADMIN'|'WAITER',auth?:string,actor?:string){const expected=this.config.get<string>(role==='ADMIN'?'BILLING_ADMIN_SERVICE_KEY':'BILLING_STAFF_SERVICE_KEY');const hash=(s:string)=>createHash('sha256').update(s).digest();if(!expected||!actor||! /^[a-zA-Z0-9._:-]{3,128}$/.test(actor)||!timingSafeEqual(hash(expected),hash(bearer(auth))))throw new UnauthorizedException();return actor;}
 @Get('staff/tables/:tableId/visits/:visitId') @Header('Cache-Control','no-store') staff(@Param('tableId',new ParseUUIDPipe()) table:string,@Param('visitId',new ParseUUIDPipe()) visit:string,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor('WAITER',auth,actor);return this.accounts.staff(table,visit);}
 @Post('staff/parts/:id/confirm-cash') cash(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string,@Headers('idempotency-key') idem?:string){return this.accounts.pay(id,undefined,key(idem),this.actor('WAITER',auth,actor));}
 @Post('staff/selections/:id/cancel') cancel(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:ReasonDto,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string,@Headers('idempotency-key') idem?:string){return this.accounts.cancelCharge(id,undefined,key(idem),body.reason,this.actor('WAITER',auth,actor));}
 @Get('admin') @Header('Cache-Control','no-store') admin(@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor('ADMIN',auth,actor);return this.accounts.adminList();}
 @Post('admin/end-payment') configure(@Body() body:EndPaymentDto,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor('ADMIN',auth,actor);return {enabled:body.enabled,blocked:true,reason:'El QR estático no autoriza consumos impagos. Falta admisión individual, límites y revocación.'};}
}
