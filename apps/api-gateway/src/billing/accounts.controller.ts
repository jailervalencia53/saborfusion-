import { Body,Controller,Get,Header,Headers,Param,ParseUUIDPipe,Post,Req,BadRequestException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { AdminRequest } from '../admin/admin-security';
import { BillingHttp } from './billing.controller';
function key(value?:string){if(!isUUID(value))throw new BadRequestException('Idempotency-Key debe ser UUID.');return value;}
@Controller('account')
export class AccountProxy {
 constructor(private readonly http:BillingHttp){}
 @Get() @Header('Cache-Control','no-store') get(@Headers('authorization') auth?:string){return this.http.request('CLIENT','/account','GET',auth);}
 @Post('plans') plan(@Body() body:unknown,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.http.request('CLIENT','/account/plans','POST',auth,body,key(idem));}
 @Post('selections/:id/:action') selection(@Param('id',new ParseUUIDPipe()) id:string,@Param('action') action:string,@Body() body:unknown,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){if(!['share','cancel'].includes(action))throw new BadRequestException();return this.http.request('CLIENT',`/account/selections/${id}/${action}`,'POST',auth,body,key(idem));}
 @Get('parts/:id/documents') @Header('Cache-Control','no-store') docs(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.http.request('CLIENT',`/account/parts/${id}/documents`,'GET',auth);}
 @Post('parts/:id/:action') part(@Param('id',new ParseUUIDPipe()) id:string,@Param('action') action:string,@Body() body:unknown,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){if(!['reserve','pay','cancel','documents'].includes(action))throw new BadRequestException();return this.http.request('CLIENT',`/account/parts/${id}/${action}`,'POST',auth,body,key(idem));}
}
@Controller('staff')
export class StaffAccountProxy {
 constructor(private readonly http:BillingHttp){}
 @Get('tables/:tableId/visits/:visitId/account') @Header('Cache-Control','no-store') get(@Param('tableId',new ParseUUIDPipe()) table:string,@Param('visitId',new ParseUUIDPipe()) visit:string,@Headers('authorization') auth?:string){return this.http.request('WAITER',`/internal/accounts/staff/tables/${table}/visits/${visit}`,'GET',auth);}
 @Post('account/parts/:id/confirm-cash') cash(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.http.request('WAITER',`/internal/accounts/staff/parts/${id}/confirm-cash`,'POST',auth,{},key(idem));}
 @Post('account/selections/:id/cancel') cancel(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.http.request('WAITER',`/internal/accounts/staff/selections/${id}/cancel`,'POST',auth,body,key(idem));}
}
@Controller('admin/accounts')
export class AdminAccountProxy {
 constructor(private readonly http:BillingHttp){}
 @Get() @Header('Cache-Control','no-store') get(@Req() request:AdminRequest){return this.http.request('ADMIN','/internal/accounts/admin','GET',undefined,undefined,undefined,request.admin?.username);}
 @Post('end-payment') configure(@Body() body:unknown,@Req() request:AdminRequest){return this.http.request('ADMIN','/internal/accounts/admin/end-payment','POST',undefined,body,undefined,request.admin?.username);}
}
