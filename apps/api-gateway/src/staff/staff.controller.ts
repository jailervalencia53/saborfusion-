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
  @Delete('notifications/:id') @Header('Cache-Control','no-store') archive(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.http.request('DELETE','/staff/notifications/'+id,auth);}
  @Post('auth/session') @Header('Cache-Control','no-store')
  login(@Body() body:unknown) { return this.http.request('POST','/staff/auth/session',undefined,body); }
  @Delete('auth/session') @HttpCode(204)
  logout(@Headers('authorization') auth?:string) { return this.http.request('DELETE','/staff/auth/session',auth); }
  @Get('tables') @Header('Cache-Control','no-store')
  tables(@Headers('authorization') auth?:string) { return this.http.request('GET','/staff/tables',auth); }
  @Post('tables/:id/sessions') @Header('Cache-Control','no-store')
  open(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string){return this.http.request('POST',`/staff/tables/${id}/sessions`,auth,body);}
  @Post('tables/:id/sessions/:sessionId/close') @HttpCode(200) @Header('Cache-Control','no-store')
  close(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Headers('authorization') auth?:string){return this.http.request('POST',`/staff/tables/${id}/sessions/${sessionId}/close`,auth);}
  @Patch('tables/:id/sessions/:sessionId/guests') @Header('Cache-Control','no-store')
  guests(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Body() body:unknown,@Headers('authorization') auth?:string){return this.http.request('PATCH',`/staff/tables/${id}/sessions/${sessionId}/guests`,auth,body);}
  @Get('notifications') @Header('Cache-Control','no-store')
  notifications(@Headers('authorization') auth?:string, @Query('before') before?:string) {
    return this.http.request('GET','/staff/notifications' + (before ? '?before=' + encodeURIComponent(before) : ''),auth);
  }
  @Get('tables/:id/checkouts') @Header('Cache-Control','no-store')
  checkouts(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Query('after') after?:string){return this.http.request('GET',`/staff/tables/${id}/checkouts`+(after?'?after='+encodeURIComponent(after):''),auth);}
  @Post('checkouts/:id/confirm-cash') @HttpCode(200) @Header('Cache-Control','no-store')
  cash(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string){return this.http.request('POST',`/staff/checkouts/${id}/confirm-cash`,auth,body);}
  @Get('tables/:id/orders') @Header('Cache-Control','no-store')
  orders(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Query('after') after?:string) {
    return this.http.request('GET','/staff/tables/' + id + '/orders' + (after ? '?after=' + encodeURIComponent(after) : ''),auth);
  }
  @Patch('orders/:id/deliver') @Header('Cache-Control','no-store')
  deliver(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string) {
    return this.http.request('PATCH','/staff/orders/' + id + '/deliver',auth);
  }
}

