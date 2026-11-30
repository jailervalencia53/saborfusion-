import { BadGatewayException, Body, Controller, Delete, Get, Header, Headers, HttpException, Injectable, Param, ParseUUIDPipe, Post, Query, Res, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
@Injectable()
export class CashierHttp {
 constructor(private readonly config:ConfigService){}
 async request(path:string,method='GET',auth?:string,body?:unknown,key?:string,response?:{setHeader:(k:string,v:string)=>void;send:(b:Buffer)=>void}){
  if(!(path==='auth/session'&&method==='POST')&&(!auth?.startsWith('Bearer ')||auth.length>256))throw new UnauthorizedException();
  let upstream:Response;try{upstream=await fetch(new URL('/cashier/'+path,this.config.getOrThrow<string>('CASHIER_SERVICE_URL')),{method,redirect:'error',signal:AbortSignal.timeout(30000),headers:{'Content-Type':'application/json',...(auth?{Authorization:auth}:{}),...(key?{'Idempotency-Key':key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});}catch{throw new BadGatewayException('Caja sin respuesta. Actualiza antes de reintentar; no vuelvas a cobrar.');}
  if(!upstream.ok){const payload:unknown=await upstream.json().catch(()=>({message:'Caja no disponible.'}));throw new HttpException(payload as object,[400,401,403,404,409,429,503].includes(upstream.status)?upstream.status:502);}
  if(response){if(!upstream.headers.get('content-type')?.startsWith('application/pdf'))throw new BadGatewayException('PDF no válido.');response.setHeader('Content-Type','application/pdf');response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');return response.send(Buffer.from(await upstream.arrayBuffer()));}
  return upstream.json() as Promise<unknown>;
 }
}
@Controller('cashier')
export class CashierProxy {
 constructor(private readonly http:CashierHttp){}
 @Delete('auth/session') logout(@Headers('authorization') auth?:string){return this.http.request('auth/session','DELETE',auth);}
 @Get('snapshot') @Header('Cache-Control','no-store') snapshot(@Headers('authorization') auth?:string){return this.http.request('snapshot','GET',auth);}
 @Post(':kind/:id/settle') settle(@Param('kind') kind:string,@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string,@Headers('idempotency-key') key?:string){if(!['checkouts','parts'].includes(kind)||!isUUID(key))throw new HttpException('Operación inválida.',400);return this.http.request(`${kind}/${id}/settle`,'POST',auth,body,key);}
 @Post('orders/:id/deliver') deliver(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Headers('idempotency-key') key?:string){if(!isUUID(key))throw new HttpException('Clave de reintento inválida.',400);return this.http.request(`orders/${id}/deliver`,'POST',auth,{},key);}
 @Get('documents') @Header('Cache-Control','no-store') documents(@Query() query:Record<string,string>,@Headers('authorization') auth?:string){return this.http.request('documents?'+new URLSearchParams(query),'GET',auth);}
 @Get('documents/:id') @Header('Cache-Control','no-store') detail(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.http.request('documents/'+id,'GET',auth);}
 @Get('documents/:id/pdf') pdf(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:Record<string,string>,@Headers('authorization') auth:string|undefined,@Res() response:{setHeader:(k:string,v:string)=>void;send:(b:Buffer)=>void}){return this.http.request(`documents/${id}/pdf?`+new URLSearchParams(query),'GET',auth,undefined,undefined,response);}
}
