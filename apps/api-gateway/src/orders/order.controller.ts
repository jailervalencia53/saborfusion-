import { isUUID } from 'class-validator';
import { BadRequestException } from '@nestjs/common';
const validKey=(key:string)=>{if(!isUUID(key))throw new BadRequestException('Idempotency-Key debe ser UUID');return key;};
import { BadGatewayException, Body, Controller, Get, Header, Headers, HttpException, Injectable, Param, ParseUUIDPipe, Patch, Post, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
@Injectable()
export class OrderHttpService {
  constructor(private readonly config:ConfigService){}
  async request(method:string,path:string,body:unknown,auth:string|undefined,key?:string){
    if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();
    try{
      const response=await fetch(new URL(path,this.config.getOrThrow<string>('ORDER_SERVICE_URL')),{method,redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:auth,'Content-Type':'application/json',...(key?{'Idempotency-Key':key}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});
      const payload:unknown=await response.json();if(response.ok)return payload;
      if([400,401,403,404,409,429,503].includes(response.status))throw new HttpException(payload as Record<string,unknown>,response.status);
      throw new BadGatewayException('Order Service no disponible');
    }catch(error){if(error instanceof HttpException)throw error;throw new BadGatewayException('No se pudo confirmar la respuesta. Reintenta con la misma clave de pedido.');}
  }
}
@Controller('orders')
export class OrderProxyController {
  constructor(private readonly upstream:OrderHttpService){}
  @Post('quote') @Header('Cache-Control','no-store') quote(@Body() body:unknown,@Headers('authorization') auth?:string){return this.upstream.request('POST','/orders/quote',body,auth);}
  @Post() @Header('Cache-Control','no-store') create(@Body() body:unknown,@Headers('authorization') auth:string|undefined,@Headers('idempotency-key') key:string){return this.upstream.request('POST','/orders',body,auth,validKey(key));}
  @Get(':id') @Header('Cache-Control','no-store') get(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.upstream.request('GET','/orders/'+id,undefined,auth);}
}
@Controller('admin/orders')
export class AdminOrderProxyController {
  constructor(private readonly upstream:OrderHttpService){}
  @Patch(':id/status') @Header('Cache-Control','no-store') status(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string){return this.upstream.request('PATCH',`/admin/orders/${id}/status`,body,auth);}
}
