import { BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Transform,Type } from 'class-transformer';
import { IsIn,IsInt,IsISO8601,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,MinLength } from 'class-validator';
const trim=({value}:{value:unknown})=>typeof value==='string'?value.trim():value;
export class IssueDocumentDto {
 @IsIn(['BOLETA','FACTURA']) kind!:'BOLETA'|'FACTURA';
 @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(150) name?:string;
 @IsOptional() @Matches(/^\d{8}$/) dni?:string;
 @IsOptional() @Matches(/^\d{11}$/) ruc?:string;
 @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(200) businessName?:string;
 @IsOptional() @Transform(trim) @IsString() @MinLength(1) @MaxLength(250) address?:string;
}
export class DocumentQuery {
 @IsOptional() @IsString() @MaxLength(100) q?:string;
 @IsOptional() @IsIn(['ISSUED','VOID']) status?:'ISSUED'|'VOID';
 @IsOptional() @IsIn(['BOLETA','FACTURA','PREBILL']) kind?:'BOLETA'|'FACTURA'|'PREBILL';
 @IsOptional() @IsUUID() orderId?:string;
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) from?:string;
 @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) to?:string;
 @Type(()=>Number) @IsInt() @Min(1) @Max(1000000) page=1;
 @Type(()=>Number) @IsInt() @Min(1) @Max(100) limit=20;
}
export class PdfQuery { @IsIn(['A4','80MM']) format:'A4'|'80MM'='A4'; }
export class VoidDocumentDto { @Transform(trim) @IsString() @MinLength(10) @MaxLength(300) reason!:string; }
export const DEMO_NOTICE='DOCUMENTO DE DEMOSTRACIÓN — SIN VALIDEZ TRIBUTARIA';
export type Actor={role:'CLIENT'|'WAITER'|'ADMIN';id:string};
export interface BillingSnapshot {
 version:1;isDemo:true;restaurant:{name:string;legalIdentity:null};currency:'PEN';timeZone:'America/Lima';issuedAt:string;
 receiver:{name:string|null;dni:string|null;ruc:string|null;businessName:string|null;address:string|null;validation:'FORMAT_ONLY'}|null;
 orders:{id:string;status:string;createdAt:string}[];
 lines:{orderId:string|null;source:'ORDER'|'PENDING_SELECTION'|'SHARED_ALLOCATION';name:string;quantity:number;notes:string;unitPriceCents:string;subtotalCents:string}[];
 payments:{checkoutId:string;method:string;amountCents:string;paidAt:string;isDemo:true}[];
 totalCents:string;paidCents:string;balanceCents:string;legacyUnverifiedCents:string;notes:string[];
}
export function receiver(body:IssueDocumentDto,total:bigint,config:ConfigService):NonNullable<BillingSnapshot['receiver']>{
 const result={name:body.name?.trim()||null,dni:body.dni||null,ruc:body.ruc||null,businessName:body.businessName?.trim()||null,address:body.address?.trim()||null,validation:'FORMAT_ONLY' as const};
 if(body.kind==='BOLETA'){
  if(result.ruc||result.businessName||result.address)throw new BadRequestException('Una boleta no admite datos de factura.');
  const threshold=BigInt(config.get<number>('BILLING_BOLETA_DNI_THRESHOLD_CENTS',0));
  if((config.get<boolean>('BILLING_BOLETA_REQUIRE_DNI',false)||threshold>0n&&total>=threshold)&&!result.dni)throw new BadRequestException('Esta configuración de demostración requiere DNI de 8 dígitos.');
 }else{
  if(result.dni||result.name)throw new BadRequestException('Usa razón social y RUC para la factura.');
  if(!result.ruc||!/^\d{11}$/.test(result.ruc)||!result.businessName)throw new BadRequestException('La factura requiere RUC de 11 dígitos y razón social.');
  if(config.get<boolean>('BILLING_FACTURA_REQUIRE_ADDRESS',false)&&!result.address)throw new BadRequestException('La configuración requiere dirección fiscal.');
 }
 return result;
}
export function centsText(value:bigint){return value.toString();}
export function money(value:string|bigint){const amount=BigInt(value);return `S/ ${(amount/100n).toLocaleString('es-PE')}.${(amount%100n).toString().padStart(2,'0')}`;}
