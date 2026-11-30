import { BadRequestException,Body,Controller,Get,Header,Headers,Param,ParseUUIDPipe,Post,Query,Res,UnauthorizedException,UseFilters } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash,timingSafeEqual } from 'node:crypto';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsUUID, isUUID } from 'class-validator';
import { BillingService,documentSummary } from './billing.service';
import { BillingPdf } from './pdf.service';
import { type Actor,DocumentQuery,IssueDocumentDto,PdfQuery,VoidDocumentDto } from './contracts';
import type { DemoDocument } from '../generated/prisma/client';
import { BillingPersistenceFilter } from './persistence.filter';
import { AdminSalesSummary, reportPeriods, type ReportPeriod } from './admin-summary';

class AssistantSalesQuery {
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(500) @IsUUID('all',{each:true}) ids!:string[];
 @IsIn(reportPeriods) period!:ReportPeriod;
}
interface BinaryResponse {setHeader:(key:string,value:string)=>void;send:(data:Buffer)=>void;}
function bearer(auth?:string){if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();return auth.slice(7);}
function key(value:string|undefined){if(!value||!isUUID(value))throw new BadRequestException('Idempotency-Key debe ser UUID.');return value;}
export async function sendPdf(pdf:BillingPdf,row:DemoDocument,query:PdfQuery,response:BinaryResponse){const content=await pdf.render(row,query.format);response.setHeader('Content-Type','application/pdf');response.setHeader('Cache-Control','no-store');response.setHeader('X-Content-Type-Options','nosniff');response.setHeader('Content-Disposition',`inline; filename="${documentSummary(row).label}-${query.format}.pdf"`);response.send(content);}
@Controller('orders')
@UseFilters(BillingPersistenceFilter)
export class ClientBillingController {
 constructor(private readonly billing:BillingService,private readonly pdf:BillingPdf){}
 @Get(':id/documents') @Header('Cache-Control','no-store') list(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.billing.clientList(id,bearer(auth));}
 @Post(':id/documents') @Header('Cache-Control','no-store') issue(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:IssueDocumentDto,@Headers('authorization') auth:string|undefined,@Headers('idempotency-key') idempotency:string|undefined){return this.billing.issue(id,body,bearer(auth),key(idempotency));}
}
@Controller('documents')
@UseFilters(BillingPersistenceFilter)
export class ClientDocumentController {
 constructor(private readonly billing:BillingService,private readonly pdf:BillingPdf){}
 @Get(':id') @Header('Cache-Control','no-store') async get(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string){return this.billing.detail(await this.billing.clientGet(id,bearer(auth)));}
 @Get(':id/pdf') async download(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PdfQuery,@Headers('authorization') auth:string|undefined,@Res() response:BinaryResponse){return sendPdf(this.pdf,await this.billing.clientGet(id,bearer(auth)),query,response);}
}
@Controller('internal/billing')
@UseFilters(BillingPersistenceFilter)
export class InternalBillingController {
 constructor(private readonly billing:BillingService,private readonly pdf:BillingPdf,private readonly config:ConfigService,private readonly summary:AdminSalesSummary){}
 @Get('admin/summary') @Header('Cache-Control','no-store') summaryGet(@Query('beverageId') beverageId?:string|string[],@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){
  this.actor('ADMIN',auth,actor);
  const ids=beverageId===undefined?[]:Array.isArray(beverageId)?beverageId:[beverageId];
  if(ids.some(id=>typeof id!=='string'||!isUUID(id)))throw new BadRequestException('Identificador de bebida inválido.');
  return this.summary.get(ids);}
 @Post('assistant/sales') @Header('Cache-Control','no-store')
 assistantSales(@Body() body:AssistantSalesQuery,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string) {
  this.actor('ADMIN',auth,actor);
  return this.summary.quantities(body.ids.map(id=>id.toLowerCase()),body.period);
 }
 private actor(role:'ADMIN'|'WAITER',auth?:string,id?:string):Actor{
  const expected=this.config.get<string>(role==='ADMIN'?'BILLING_ADMIN_SERVICE_KEY':'BILLING_STAFF_SERVICE_KEY');const hash=(value:string)=>createHash('sha256').update(value).digest();
  if(!expected||!auth?.startsWith('Bearer ')||auth.length>256||!timingSafeEqual(hash(expected),hash(auth.slice(7)))||!id||! /^[a-zA-Z0-9._:-]{3,128}$/.test(id))throw new UnauthorizedException();return {role,id};
 }
 @Get('admin/documents') @Header('Cache-Control','no-store') list(@Query() query:DocumentQuery,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor('ADMIN',auth,actor);return this.billing.adminList(query);}
 @Get('admin/documents/:id') @Header('Cache-Control','no-store') async detail(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor('ADMIN',auth,actor);return this.billing.detail(await this.billing.adminGet(id),true);}
 @Get('admin/documents/:id/pdf') async pdfAdmin(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PdfQuery,@Headers('authorization') auth:string|undefined,@Headers('x-billing-actor') actor:string|undefined,@Res() response:BinaryResponse){this.actor('ADMIN',auth,actor);return sendPdf(this.pdf,await this.billing.adminGet(id),query,response);}
 @Post('admin/documents/:id/void') @Header('Cache-Control','no-store') void(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:VoidDocumentDto,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){return this.billing.void(id,body.reason,this.actor('ADMIN',auth,actor));}
 @Post('staff/tables/:tableId/visits/:visitId/prebill') @Header('Cache-Control','no-store') prebill(@Param('tableId',new ParseUUIDPipe()) table:string,@Param('visitId',new ParseUUIDPipe()) visit:string,@Headers('authorization') auth:string|undefined,@Headers('x-billing-actor') actor:string|undefined,@Headers('idempotency-key') idempotency:string|undefined){return this.billing.prebill(table,visit,this.actor('WAITER',auth,actor),key(idempotency));}
 @Get('staff/tables/:tableId/visits/:visitId/documents') @Header('Cache-Control','no-store') staffList(@Param('tableId',new ParseUUIDPipe()) table:string,@Param('visitId',new ParseUUIDPipe()) visit:string,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor('WAITER',auth,actor);return this.billing.staffList(table,visit);}
 @Get('staff/documents/:id') @Header('Cache-Control','no-store') async staffGet(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth?:string,@Headers('x-billing-actor') actor?:string){this.actor('WAITER',auth,actor);return this.billing.detail(await this.billing.staffGet(id));}
 @Get('staff/documents/:id/pdf') async staffPdf(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:PdfQuery,@Headers('authorization') auth:string|undefined,@Headers('x-billing-actor') actor:string|undefined,@Res() response:BinaryResponse){this.actor('WAITER',auth,actor);return sendPdf(this.pdf,await this.billing.staffGet(id),query,response);}
 @Get('staff/documents/:id/print') async staffPrint(@Param('id',new ParseUUIDPipe()) id:string,@Headers('authorization') auth:string|undefined,@Headers('x-billing-actor') actor:string|undefined,@Res() response:BinaryResponse){return sendPdf(this.pdf,await this.billing.staffPrint(id,this.actor('WAITER',auth,actor)),{format:'80MM'},response);}
}
