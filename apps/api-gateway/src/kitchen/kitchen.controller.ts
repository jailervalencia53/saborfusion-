import { BadGatewayException, Body, Controller, Delete, Get, Header, Headers, HttpCode, HttpException, Injectable, Param, ParseUUIDPipe, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class KitchenHttpService {
 constructor(private readonly config:ConfigService){}
 async request(method:string,path:string,auth?:string,body?:unknown){
  if(path!=='/kitchen/auth/session'||method!=='POST')if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();
  try{const response=await fetch(this.config.getOrThrow<string>('KITCHEN_SERVICE_URL')+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json',...(auth?{Authorization:auth}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});if(response.status===204)return;if(response.ok)return await response.json() as unknown;const payload=await response.json() as object;if([400,401,403,404,409,429,503].includes(response.status))throw new HttpException(payload,response.status);throw new BadGatewayException('Cocina no disponible');}catch(error){if(error instanceof HttpException)throw error;throw new BadGatewayException('Sin respuesta de cocina. Sincroniza antes de reintentar.');}
 }
}
@Controller('kitchen')
export class KitchenProxyController {
 constructor(private readonly http:KitchenHttpService){}
 @Post('auth/session') @Header('Cache-Control','no-store') login(@Body() body:unknown){return this.http.request('POST','/kitchen/auth/session',undefined,body);}
 @Delete('auth/session') @HttpCode(204) logout(@Headers('authorization') auth?:string){return this.http.request('DELETE','/kitchen/auth/session',auth);}
 @Get('tickets') @Header('Cache-Control','no-store') list(@Headers('authorization') auth?:string){return this.http.request('GET','/kitchen/tickets',auth);}
 @Post('tickets/:id/start') @HttpCode(200) @Header('Cache-Control','no-store') start(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string){return this.http.request('POST',`/kitchen/tickets/${id}/start`,auth,body);}
 @Post('tickets/:id/ready') @HttpCode(200) @Header('Cache-Control','no-store') ready(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string){return this.http.request('POST',`/kitchen/tickets/${id}/ready`,auth,body);}
}
