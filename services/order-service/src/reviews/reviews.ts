import { BadRequestException,Body,ConflictException,Controller,Get,Header,Headers,HttpException,Injectable,NotFoundException,Param,ParseUUIDPipe,Post,Query,UnauthorizedException,UseFilters } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Transform,Type } from 'class-transformer';
import { ArrayMaxSize,ArrayMinSize,IsArray,IsIn,IsInt,IsISO8601,IsOptional,IsString,IsUUID,Max,MaxLength,Min,MinLength,Matches,isUUID } from 'class-validator';
import { createHash,randomUUID,timingSafeEqual } from 'node:crypto';
import { PrismaService } from '../prisma.service';
import { UpstreamService } from '../upstream.service';
import { digest } from '../policy';
import { Prisma,type CustomerReview } from '../generated/prisma/client';
import { BillingPersistenceFilter } from '../billing/persistence.filter';
import { reportPeriods, reportWindow, type ReportPeriod } from '../billing/admin-summary';
const clean=({value}:{value:unknown})=>typeof value==='string'?value.trim().normalize('NFC'):value;
export class NewReview {
 @IsIn(['EXPERIENCE','PRODUCT']) kind!:'EXPERIENCE'|'PRODUCT';
 @IsOptional() @IsUUID() orderId?:string;
 @IsOptional() @IsUUID() productId?:string;
 @IsInt() @Min(1) @Max(5) stars!:number;
 @IsOptional() @Transform(clean) @IsString() @MaxLength(1000) @Matches(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/u) comment='';
}
export class ReviewQuery {
 @IsOptional() @IsIn(['EXPERIENCE','PRODUCT']) kind?:string;
 @IsOptional() @IsIn(['PENDING','APPROVED','HIDDEN']) status?:string;
 @IsOptional() @Type(()=>Number) @IsInt() @Min(1) @Max(5) stars?:number;
 @IsOptional() @IsUUID() productId?:string;
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) from?:string;
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) to?:string;
 @Type(()=>Number) @IsInt() @Min(1) @Max(100000) page=1;
}
export class RatingQuery {
 @Transform(({value}:{value:unknown})=>typeof value==='string'?value.split(','):value) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all',{each:true}) ids!:string[];
 @IsOptional() @IsIn(reportPeriods) period?:ReportPeriod;
}
export class ModerateReview { @IsIn(['APPROVED','HIDDEN']) status!:'APPROVED'|'HIDDEN'; @Transform(clean) @IsString() @MinLength(10) @MaxLength(300) reason!:string; }
const safe=(r:CustomerReview)=>({id:r.id,kind:r.kind,orderId:r.orderId,productId:r.productId,stars:r.stars,comment:r.comment,status:r.status,createdAt:r.createdAt});
function eligibleWhere(grantId:string,sessionId:string):Prisma.OrderWhereInput{return {diningSessionId:sessionId,status:'DELIVERED',OR:[{clientGrantId:grantId},{checkout:{sharedCharge:{status:'PAID',units:{some:{allocations:{some:{part:{ownerGrantId:grantId,status:'PAID'}}}}}}}}]};}
function eligibleInclude(grantId:string){return {items:true,checkout:{select:{sharedCharge:{select:{units:{where:{allocations:{some:{part:{ownerGrantId:grantId,status:'PAID'}}}},select:{productId:true}}}}}}} as const;}
@Injectable()
export class ReviewService {
 constructor(private readonly db:PrismaService,private readonly access:UpstreamService){}
 async own(token:string){const auth=await this.access.access(token,'READ');const orders=await this.db.order.findMany({where:eligibleWhere(auth.grantId,auth.diningSessionId),include:eligibleInclude(auth.grantId),orderBy:{createdAt:'desc'}});const rows=await this.db.customerReview.findMany({where:{grantId:auth.grantId,sessionId:auth.diningSessionId},orderBy:{createdAt:'desc'}});return {data:rows.map(safe),eligible:orders.map(order=>{const paid=new Set(order.checkout?.sharedCharge?.units.map(u=>u.productId));return {id:order.id,createdAt:order.createdAt,items:order.items.filter(i=>order.clientGrantId===auth.grantId||paid.has(i.productId)).map(i=>({productId:i.productId,name:i.name}))};}),expiresAt:auth.expiresAt};}
 async create(body:NewReview,token:string,key:string){
  const auth=await this.access.access(token,'READ');const hash=digest({kind:body.kind,orderId:body.kind==='PRODUCT'?body.orderId:null,productId:body.kind==='PRODUCT'?body.productId:null,stars:body.stars,comment:body.comment??''});
  return this.db.$transaction(async tx=>{
   await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${auth.grantId},14))`;
   const prior=await tx.customerReview.findUnique({where:{grantId_idempotencyKey:{grantId:auth.grantId,idempotencyKey:key}}});if(prior){if(prior.requestHash!==hash)throw new ConflictException('La clave corresponde a otra reseña.');return safe(prior);}
   if(body.kind==='EXPERIENCE'&&(body.orderId||body.productId)||body.kind==='PRODUCT'&&(!body.orderId||!body.productId))throw new BadRequestException('La referencia de consumo no corresponde al tipo de reseña.');
   const order=await tx.order.findFirst({where:{...eligibleWhere(auth.grantId,auth.diningSessionId),...(body.kind==='PRODUCT'?{id:body.orderId}:{} )},include:eligibleInclude(auth.grantId),orderBy:{createdAt:'asc'}});if(!order)throw new ConflictException('Solo puedes valorar después de recibir un consumo propio entregado.');
   const paid=new Set(order.checkout?.sharedCharge?.units.map(u=>u.productId));
   const item=body.kind==='PRODUCT'?order.items.find(i=>i.productId===body.productId&&(order.clientGrantId===auth.grantId||paid.has(i.productId))):undefined;if(body.kind==='PRODUCT'&&!item)throw new NotFoundException('Ese plato no pertenece a tu consumo entregado.');
   const scopeId=item?.id??auth.diningSessionId;const duplicate=await tx.customerReview.findUnique({where:{grantId_kind_scopeId:{grantId:auth.grantId,kind:body.kind,scopeId}}});if(duplicate){if(duplicate.requestHash===hash)return safe(duplicate);throw new ConflictException('Ya valoraste este consumo. La reseña no se edita.');}
   if(await tx.customerReview.count({where:{grantId:auth.grantId,createdAt:{gt:new Date(Date.now()-60000)}}})>=5)throw new HttpException('Espera un minuto antes de registrar más valoraciones.',429);
   return safe(await tx.customerReview.create({data:{id:randomUUID(),grantId:auth.grantId,sessionId:auth.diningSessionId,kind:body.kind,scopeId,orderId:order.id,itemId:item?.id,productId:item?.productId,stars:body.stars,comment:body.comment??'',idempotencyKey:key,requestHash:hash}}));
  },{timeout:10000});
 }
 async ratings(ids:string[],period?:ReportPeriod){const rows=await this.db.customerReview.groupBy({by:['productId'],where:{kind:'PRODUCT',status:'APPROVED',productId:{in:[...new Set(ids)]},...(period?{createdAt:reportWindow(period)}:{})},_avg:{stars:true},_count:{id:true}});return {data:[...new Set(ids)].map(productId=>{const row=rows.find(r=>r.productId===productId);return {productId,count:row?._count.id??0,average:row?Number(row._avg.stars!.toFixed(2)):null};})};}
 async list(q:ReviewQuery){const from=q.from?new Date(q.from+'T00:00:00-05:00'):undefined,to=q.to?new Date(new Date(q.to+'T00:00:00-05:00').getTime()+86400000):undefined;if(from&&to&&from>=to)throw new BadRequestException('Intervalo de fechas inválido.');const where:Prisma.CustomerReviewWhereInput={...(q.kind?{kind:q.kind}:{}),...(q.status?{status:q.status}:{}),...(q.stars?{stars:q.stars}:{}),...(q.productId?{productId:q.productId}:{}),...(from||to?{createdAt:{...(from?{gte:from}:{}),...(to?{lt:to}:{})}}:{})};const [rows,total]=await this.db.$transaction([this.db.customerReview.findMany({where,include:{item:{select:{name:true}},audit:{orderBy:{createdAt:'asc'},select:{actor:true,fromStatus:true,toStatus:true,reason:true,createdAt:true}}},orderBy:[{createdAt:'desc'},{id:'desc'}],take:30,skip:(q.page-1)*30}),this.db.customerReview.count({where})]);return {data:rows.map(r=>({...safe(r),productName:r.item?.name??null,audit:r.audit})),total,page:q.page};}
 async moderate(id:string,body:ModerateReview,actor:string){return this.db.$transaction(async tx=>{await tx.$queryRaw`SELECT id FROM "CustomerReview" WHERE id=${id}::uuid FOR UPDATE`;const row=await tx.customerReview.findUnique({where:{id}});if(!row)throw new NotFoundException();if(row.status===body.status)return safe(row);const result=await tx.customerReview.update({where:{id},data:{status:body.status}});await tx.reviewAudit.create({data:{id:randomUUID(),reviewId:id,actor,fromStatus:row.status,toStatus:body.status,reason:body.reason}});return safe(result);});}
}
function bearer(auth?:string){if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();return auth.slice(7);}
@Controller('reviews') @UseFilters(BillingPersistenceFilter)
export class ReviewController {
 constructor(private readonly reviews:ReviewService){}
 @Get('products') @Header('Cache-Control','no-store') ratings(@Query() q:RatingQuery){return this.reviews.ratings(q.ids,q.period);}
 @Get('mine') @Header('Cache-Control','no-store') own(@Headers('authorization') auth?:string){return this.reviews.own(bearer(auth));}
 @Post() @Header('Cache-Control','no-store') create(@Body() body:NewReview,@Headers('authorization') auth?:string,@Headers('idempotency-key') key?:string){if(!isUUID(key))throw new BadRequestException('Idempotency-Key debe ser UUID.');return this.reviews.create(body,bearer(auth),key!);}
}
@Controller('internal/reviews') @UseFilters(BillingPersistenceFilter)
export class AdminReviewController {
 constructor(private readonly reviews:ReviewService,private readonly config:ConfigService){}
 private actor(auth?:string,actor?:string){const key=this.config.get<string>('BILLING_ADMIN_SERVICE_KEY');const hash=(s:string)=>createHash('sha256').update(s).digest();if(!key||!actor||! /^[a-zA-Z0-9._:-]{3,128}$/.test(actor)||!timingSafeEqual(hash(key),hash(bearer(auth))))throw new UnauthorizedException();return actor;}
 @Get() @Header('Cache-Control','no-store') list(@Query() q:ReviewQuery,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor(auth,actor);return this.reviews.list(q);}
 @Post(':id/moderate') moderate(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:ModerateReview,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){return this.reviews.moderate(id,body,this.actor(auth,actor));}
}
