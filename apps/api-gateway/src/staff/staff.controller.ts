import { BadGatewayException, Body, Controller, Delete, Get, Header, Headers, HttpCode, HttpException, Injectable, Param, ParseUUIDPipe, Patch, Post, Query, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class StaffHttpService {
 constructor(private readonly config:ConfigService){}
 async request(method:string,path:string,auth?:string,body?:unknown){
  if(path!=='/staff/auth/session'||method!=='POST')if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();
  try{const response=await fetch(this.config.getOrThrow<string>('NOTIFICATION_SERVICE_URL')+path,{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{'Content-Type':'application/json',...(auth?{Authorization:auth}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});if(response.status===204)return;if(response.ok)return await response.json() as unknown;const payload=await response.json() as object;if([400,401,403,404,409,429,503].includes(response.status))throw new HttpException(payload,response.status);throw new BadGatewayException('Servicio de mozos no disponible');}catch(error){if(error instanceof HttpException)throw error;throw new BadGatewayException('Servicio de mozos sin respuesta.');}
 }
}

@Controller('staff')
export class StaffProxyController {
  constructor(private readonly http: StaffHttpService) {}
  @Post('auth/session') @Header('Cache-Control','no-store')
  login(@Body() body:unknown) { return this.http.request('POST','/staff/auth/session',undefined,body); }
  @Delete('auth/session') @HttpCode(204)
  logout(@Headers('authorization') auth?:string) { return this.http.request('DELETE','/staff/auth/session',auth); }
  @Get('tables') @Header('Cache-Control','no-store')
  tables(@Headers('authorization') auth?:string) { return this.http.request('GET','/staff/tables',auth); }
  @Get('notifications') @Header('Cache-Control','no-store')
  notifications(@Headers('authorization') auth?:string, @Query('before') before?:string) {
    return this.http.request('GET','/staff/notifications' + (before ? '?before=' + encodeURIComponent(before) : ''),auth);
  }
  @Get('tables/:id/orders') @Header('Cache-Control','no-store')
  orders(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Query('after') after?:string) {
    return this.http.request('GET','/staff/tables/' + id + '/orders' + (after ? '?after=' + encodeURIComponent(after) : ''),auth);
  }
  @Patch('orders/:id/deliver') @Header('Cache-Control','no-store')
  deliver(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string) {
    return this.http.request('PATCH','/staff/orders/' + id + '/deliver',auth);
  }
}

