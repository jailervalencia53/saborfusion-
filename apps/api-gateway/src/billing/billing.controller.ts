import { BadGatewayException,Body,Controller,Get,Header,Headers,HttpException,Injectable,Param,ParseUUIDPipe,Post,Query,Req,Res,UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import type { AdminRequest } from '../admin/admin-security';
import { AdminMenuHttp } from '../admin/admin.controller';
interface BinaryResponse {setHeader:(key:string,value:string)=>void;send:(value:Buffer)=>void;}
function idempotency(key?:string){if(!key||!isUUID(key))throw new HttpException('Idempotency-Key debe ser UUID',400);return key;}
@Injectable()
export class BillingHttp {
 constructor(private readonly config:ConfigService){}
 private async fetch(url:string,method:string,body:unknown,headers:Record<string,string>){try{return await fetch(url,{method,headers:{...headers,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(20000),...(body!==undefined?{body:JSON.stringify(body)}:{})});}catch{throw new BadGatewayException('No se pudo confirmar la respuesta. Consulta el historial y reintenta con la misma clave.');}}
 async request(role:'CLIENT'|'ADMIN'|'WAITER',path:string,method:string,auth:string|undefined,body?:unknown,key?:string,adminId?:string,response?:BinaryResponse){
  let authorization:string,actor='';
  if(role==='ADMIN'){
   if(!adminId)throw new UnauthorizedException();authorization='Bearer '+this.config.getOrThrow<string>('BILLING_ADMIN_SERVICE_KEY');actor=adminId;
  }else if(role==='WAITER'){
   if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();
   const verified=await this.fetch(this.config.getOrThrow<string>('NOTIFICATION_SERVICE_URL')+'/staff/auth/session','GET',undefined,{Authorization:auth});
   if(!verified.ok){if([401,403].includes(verified.status))throw new UnauthorizedException('Sesión del mozo vencida.');throw new BadGatewayException('No se pudo comprobar la sesión del mozo. Reintenta cuando vuelva la conexión.');}
   const session=await verified.json() as {id:string;role:string;expiresAt:string};
   if(session.role!=='waiter'||!/^[a-f0-9]{64}$/.test(session.id)||!Number.isFinite(Date.parse(session.expiresAt))||Date.parse(session.expiresAt)<=Date.now())throw new UnauthorizedException();
   actor=session.id;authorization='Bearer '+this.config.getOrThrow<string>('BILLING_STAFF_SERVICE_KEY');
  }else{if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();authorization=auth;}
  const upstream=await this.fetch(new URL(path,this.config.getOrThrow<string>('ORDER_SERVICE_URL')).toString(),method,body,{Authorization:authorization,...(actor?{'X-Billing-Actor':actor}:{}),...(key?{'Idempotency-Key':key}:{})});
  if(!upstream.ok){const payload:unknown=await upstream.json().catch(()=>({message:'No se pudo completar la operación.'}));throw new HttpException(payload as object,[400,401,403,404,409,429,503].includes(upstream.status)?upstream.status:502);}
  if(response){if(!upstream.headers.get('content-type')?.startsWith('application/pdf'))throw new BadGatewayException('PDF inválido.');const content=Buffer.from(await upstream.arrayBuffer());if(content.length>20*1024*1024)throw new BadGatewayException('Documento demasiado grande.');response.setHeader('Content-Type','application/pdf');response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');const disposition=upstream.headers.get('content-disposition')||'inline; filename="documento-demo.pdf"';response.setHeader('Content-Disposition',disposition);response.send(content);return;}
  return upstream.json() as Promise<unknown>;
 }
}
@Controller()
export class ClientBillingProxy {
 constructor(private readonly http:BillingHttp){}
 @Get('orders/:id/documents') @Header('Cache-Control','no-store') list(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.http.request('CLIENT',`/orders/${id}/documents`,'GET',auth);}
 @Post('orders/:id/documents') @Header('Cache-Control','no-store') issue(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth:string|undefined,@Headers('idempotency-key') key?:string){return this.http.request('CLIENT',`/orders/${id}/documents`,'POST',auth,body,idempotency(key));}
 @Get('documents/:id') @Header('Cache-Control','no-store') detail(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.http.request('CLIENT','/documents/'+id,'GET',auth);}
 @Get('documents/:id/pdf') pdf(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:Record<string,string>,@Headers('authorization') auth:string|undefined,@Res() response:BinaryResponse){return this.http.request('CLIENT','/documents/'+id+'/pdf?'+new URLSearchParams(query),'GET',auth,undefined,undefined,undefined,response);}
}
@Controller('admin/documents')
export class AdminBillingProxy {
 constructor(private readonly http:BillingHttp){}
 @Get() list(@Query() query:Record<string,string>,@Req() request:AdminRequest){return this.http.request('ADMIN','/internal/billing/admin/documents?'+new URLSearchParams(query),'GET',undefined,undefined,undefined,request.admin?.username);}
 @Get(':id') detail(@Param('id',new ParseUUIDPipe()) id:string,@Req() request:AdminRequest){return this.http.request('ADMIN','/internal/billing/admin/documents/'+id,'GET',undefined,undefined,undefined,request.admin?.username);}
 @Get(':id/pdf') pdf(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:Record<string,string>,@Req() request:AdminRequest,@Res() response:BinaryResponse){return this.http.request('ADMIN','/internal/billing/admin/documents/'+id+'/pdf?'+new URLSearchParams(query),'GET',undefined,undefined,undefined,request.admin?.username,response);}
 @Post(':id/void') void(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Req() request:AdminRequest){return this.http.request('ADMIN','/internal/billing/admin/documents/'+id+'/void','POST',undefined,body,undefined,request.admin?.username);}
}
@Controller('admin/summary')
export class AdminSummaryProxy {
 constructor(private readonly http:BillingHttp, private readonly menu:AdminMenuHttp){}
 @Get() @Header('Cache-Control','no-store') async get(@Req() request:AdminRequest){
  const {ids}=await this.menu.request('GET','/admin/beverage-ids') as {ids:string[]};
  const query=new URLSearchParams(ids.map(id=>['beverageId',id]));
  return this.http.request('ADMIN','/internal/billing/admin/summary?'+query,'GET',undefined,undefined,undefined,request.admin?.username);
 }
}
@Controller('staff')
export class StaffBillingProxy {
 constructor(private readonly http:BillingHttp){}
 @Post('tables/:tableId/visits/:visitId/prebill') @Header('Cache-Control','no-store') prebill(@Param('tableId',new ParseUUIDPipe()) table:string,@Param('visitId',new ParseUUIDPipe()) visit:string,@Headers('authorization') auth:string|undefined,@Headers('idempotency-key') key?:string){return this.http.request('WAITER',`/internal/billing/staff/tables/${table}/visits/${visit}/prebill`,'POST',auth,{},idempotency(key));}
 @Get('tables/:tableId/visits/:visitId/documents') @Header('Cache-Control','no-store') list(@Param('tableId',new ParseUUIDPipe()) table:string,@Param('visitId',new ParseUUIDPipe()) visit:string,@Headers('authorization') auth?:string){return this.http.request('WAITER',`/internal/billing/staff/tables/${table}/visits/${visit}/documents`,'GET',auth);}
 @Get('documents/:id') @Header('Cache-Control','no-store') detail(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.http.request('WAITER','/internal/billing/staff/documents/'+id,'GET',auth);}
 @Get('documents/:id/pdf') pdf(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:Record<string,string>,@Headers('authorization') auth:string|undefined,@Res() response:BinaryResponse){return this.http.request('WAITER','/internal/billing/staff/documents/'+id+'/pdf?'+new URLSearchParams(query),'GET',auth,undefined,undefined,undefined,response);}
 @Get('documents/:id/print') print(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth:string|undefined,@Res() response:BinaryResponse){return this.http.request('WAITER','/internal/billing/staff/documents/'+id+'/print','GET',auth,undefined,undefined,undefined,response);}
}
