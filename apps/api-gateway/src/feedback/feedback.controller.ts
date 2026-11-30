import { BadGatewayException,BadRequestException,Body,Controller,Get,Header,Headers,HttpException,Injectable,Param,ParseUUIDPipe,Post,Query,Req,UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { isUUID } from 'class-validator';
import type { AdminRequest } from '../admin/admin-security';
function key(value?:string){if(!isUUID(value))throw new BadRequestException('Idempotency-Key debe ser UUID.');return value;}
@Injectable()
export class FeedbackHttp {
 constructor(private readonly config:ConfigService){}
 async call(service:'ORDER'|'NOTIFICATION',path:string,method='GET',auth?:string,body?:unknown,idem?:string,admin?:string){
  const authorization=admin?'Bearer '+this.config.getOrThrow<string>('BILLING_ADMIN_SERVICE_KEY'):auth;
  if(path!=='/reviews/products'&&!path.startsWith('/reviews/products?')&&!authorization?.startsWith('Bearer '))throw new UnauthorizedException();
  let response:Response;try{response=await fetch(this.config.getOrThrow<string>(service+'_SERVICE_URL')+path,{method,redirect:'error',signal:AbortSignal.timeout(12000),headers:{'Content-Type':'application/json',...(authorization?{Authorization:authorization}:{}),...(idem?{'Idempotency-Key':idem}:{}),...(admin?{'X-Billing-Actor':admin}:{})},...(body!==undefined?{body:JSON.stringify(body)}:{})});}catch{throw new BadGatewayException('Servicio temporalmente sin respuesta. Consulta el estado antes de reintentar la misma operación.');}
  const payload:unknown=await response.json().catch(()=>({message:'Respuesta incompleta.'}));if(!response.ok)throw new HttpException(payload as object,[400,401,403,404,409,429,503].includes(response.status)?response.status:502);return payload;
 }
}
@Controller('reviews')
export class ReviewProxy {
 constructor(private readonly http:FeedbackHttp){}
 @Get('products') @Header('Cache-Control','no-store') products(@Query() query:Record<string,string>){return this.http.call('ORDER','/reviews/products?'+new URLSearchParams(query));}
 @Get('mine') @Header('Cache-Control','no-store') mine(@Headers('authorization') auth?:string){return this.http.call('ORDER','/reviews/mine','GET',auth);}
 @Post() @Header('Cache-Control','no-store') create(@Body() body:unknown,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.http.call('ORDER','/reviews','POST',auth,body,key(idem));}
}
@Controller('attention')
export class AttentionProxy {
 constructor(private readonly http:FeedbackHttp){}
 @Get() @Header('Cache-Control','no-store') list(@Headers('authorization') auth?:string,@Query() query?:Record<string,string>){return this.http.call('NOTIFICATION','/attention?'+new URLSearchParams(query),'GET',auth);}
 @Post() @Header('Cache-Control','no-store') create(@Body() body:unknown,@Headers('authorization') auth?:string,@Headers('idempotency-key') idem?:string){return this.http.call('NOTIFICATION','/attention','POST',auth,body,key(idem));}
}
@Controller('staff/attention')
export class StaffAttentionProxy {
 constructor(private readonly http:FeedbackHttp){}
 @Get() @Header('Cache-Control','no-store') list(@Headers('authorization') auth?:string){return this.http.call('NOTIFICATION','/staff/attention','GET',auth);}
 @Post(':id/status') change(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Headers('authorization') auth?:string){return this.http.call('NOTIFICATION',`/staff/attention/${id}/status`,'POST',auth,body);}
}
@Controller('admin')
export class AdminFeedbackProxy {
 constructor(private readonly http:FeedbackHttp){}
 @Get('reviews') @Header('Cache-Control','no-store') reviews(@Query() query:Record<string,string>,@Req() request:AdminRequest){if(!request.admin)throw new UnauthorizedException();return this.http.call('ORDER','/internal/reviews?'+new URLSearchParams(query),'GET',undefined,undefined,undefined,request.admin.username);}
 @Post('reviews/:id/moderate') moderate(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown,@Req() request:AdminRequest){if(!request.admin)throw new UnauthorizedException();return this.http.call('ORDER',`/internal/reviews/${id}/moderate`,'POST',undefined,body,undefined,request.admin.username);}
 @Get('attention') @Header('Cache-Control','no-store') attention(@Query() query:Record<string,string>,@Req() request:AdminRequest){if(!request.admin)throw new UnauthorizedException();return this.http.call('NOTIFICATION','/internal/attention?'+new URLSearchParams(query),'GET',undefined,undefined,undefined,request.admin.username);}
}
