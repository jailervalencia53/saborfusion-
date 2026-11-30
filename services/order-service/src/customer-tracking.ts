import { Body, Controller, Get, Header, Headers, Injectable, NotFoundException, Param, ParseUUIDPipe, Post, Query, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn,IsInt, IsOptional, IsUUID, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { createHash,timingSafeEqual } from 'node:crypto';
import { PrismaService } from './prisma.service';
import { UpstreamService } from './upstream.service';
import { serialize } from './orders.service';
class MyOrdersQuery { @IsOptional() @IsUUID() after?:string; @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20; }
class AuthorizeDto { @Matches(/^[a-f0-9]{64}$/) token!:string; @IsOptional() @IsUUID() orderId?:string; @IsOptional() @IsIn(['READ','CREATE']) intent?:'READ'|'CREATE'; }
const bearer=(value?:string)=>{if(!value?.startsWith('Bearer ')||value.length>256)throw new UnauthorizedException();return value.slice(7);};
const selection={id:true,status:true,version:true,tableNumber:true,fulfillment:true,notes:true,createdAt:true,updatedAt:true,
 items:{select:{productId:true,name:true,quantity:true,notes:true,unitPriceCents:true,subtotalCents:true},orderBy:{productId:'asc' as const}},
 statusEvents:{select:{id:true,status:true,version:true,occurredAt:true},orderBy:{version:'asc' as const}},
 checkout:{select:{status:true,isDemo:true,method:true,settledMethod:true,paidAt:true,totalCents:true,sharedCharge:{select:{id:true}}}},totalCents:true} as const;
@Injectable()
export class CustomerTrackingService {
  constructor(private readonly db:PrismaService,private readonly upstream:UpstreamService,private readonly config:ConfigService){}
  async authorize(token:string,orderId?:string,intent:'READ'|'CREATE'='READ'){
    const access=await this.upstream.access(token,intent);
    if(orderId&&!await this.db.order.findFirst({where:{id:orderId,clientGrantId:access.grantId},select:{id:true}}))throw new NotFoundException('Pedido no encontrado');
    return {grantId:access.grantId,expiresAt:access.expiresAt,diningSessionId:access.diningSessionId,tableId:access.tableId,tableNumber:access.tableNumber};
  }
  async audience(id:string){const row=await this.db.order.findUnique({where:{id},select:{clientGrantId:true,version:true}});if(!row)throw new NotFoundException();return {grantId:row.clientGrantId,version:row.version};}
  private async receipts(ids:string[]){
    if(!ids.length)return {available:true,data:[] as {id:string;receivedAt:string|null}[]};
    try{
      const response=await fetch(new URL('/internal/tracking/receipts',this.config.getOrThrow<string>('KITCHEN_SERVICE_URL')),{method:'POST',redirect:'error',signal:AbortSignal.timeout(3500),headers:{'Content-Type':'application/json',Authorization:'Bearer '+this.config.getOrThrow<string>('KITCHEN_TRACKING_SERVICE_KEY')},body:JSON.stringify({orderIds:ids})});
      const body=await response.json() as {data?:{id:string;receivedAt:string|null}[]};
      if(!response.ok||!Array.isArray(body.data)||body.data.some(row=>!ids.includes(row.id)||(row.receivedAt!==null&&(typeof row.receivedAt!=='string'||!Number.isFinite(Date.parse(row.receivedAt))))))throw Error('Invalid receipt');
      return {available:true,data:body.data};
    }catch{return {available:false,data:[] as {id:string;receivedAt:string|null}[]};}
  }
  async list(token:string,query:MyOrdersQuery,id?:string){
    const access=await this.upstream.access(token,'READ');
    const rows=await this.db.order.findMany({where:{clientGrantId:access.grantId,...(id?{id}:{}),...(query.after?{id:{gt:query.after}}:{})},select:selection,orderBy:{id:'asc'},take:query.limit});
    if(id&&!rows.length)throw new NotFoundException('Pedido no encontrado');
    const receipts=await this.receipts(rows.map(row=>row.id));
    return {data:rows.map(({checkout,statusEvents,...row})=>{
      const receipt=receipts.data.find(receipt=>receipt.id===row.id);
      return serialize({...row,history:statusEvents,payment:checkout?.status==='PAID'?{method:checkout.sharedCharge?'SHARED':(checkout.settledMethod??checkout.method),isDemo:checkout.isDemo,paidAt:checkout.paidAt,totalCents:checkout.totalCents}:null,kitchen:{available:receipts.available,received:!!receipt,receivedAt:receipt?.receivedAt??null}});
    }),next:!id&&rows.length===query.limit?rows.at(-1)!.id:null,expiresAt:access.expiresAt};
  }
}
@Controller('orders')
export class CustomerOrdersController {
  constructor(private readonly service:CustomerTrackingService){}
  @Get() @Header('Cache-Control','no-store') list(@Headers('authorization') auth:string|undefined,@Query() query:MyOrdersQuery){return this.service.list(bearer(auth),query);}
  @Get(':id/tracking') @Header('Cache-Control','no-store') async get(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return (await this.service.list(bearer(auth),{limit:1},id)).data[0];}
}
@Controller('internal/customer')
export class CustomerInternalController {
  constructor(private readonly service:CustomerTrackingService,private readonly config:ConfigService){}
  private check(auth?:string){const key=this.config.get<string>('ORDER_NOTIFICATION_SERVICE_KEY');const hash=(s:string)=>createHash('sha256').update(s).digest();if(!key||!auth?.startsWith('Bearer ')||auth.length>256||!timingSafeEqual(hash(key),hash(auth.slice(7))))throw new UnauthorizedException();}
  @Post('authorize') @Header('Cache-Control','no-store') authorize(@Body() body:AuthorizeDto,@Headers('authorization') auth?:string){this.check(auth);return this.service.authorize(body.token,body.orderId,body.intent);}
  @Get('orders/:id/audience') @Header('Cache-Control','no-store') audience(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){this.check(auth);return this.service.audience(id);}
}
