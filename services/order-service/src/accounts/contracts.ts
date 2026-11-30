import { settlementMethods, type SettlementMethod } from '../payment-methods';
import { ArrayMaxSize,ArrayMinSize,IsArray,IsIn,IsInt,IsOptional,IsUUID,Max,Min,MinLength,MaxLength,IsString,ValidateNested } from 'class-validator';
import {Type} from 'class-transformer';
import {IssueDocumentDto} from '../billing/contracts';
export class PlanDto {
 @IsIn(['ALL','EQUAL','PRODUCT','AMOUNT']) mode!:'ALL'|'EQUAL'|'PRODUCT'|'AMOUNT';
 @IsOptional() @IsInt() @Min(2) @Max(30) people?:number;
 @IsOptional() @IsInt() @Min(1) @Max(100000000) amountCents?:number;
 @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @IsUUID('all',{each:true}) unitIds?:string[];
}
export class ReserveDto { @IsIn(settlementMethods) method!:SettlementMethod; @IsOptional() @ValidateNested() @Type(()=>IssueDocumentDto) receipt?:IssueDocumentDto; }
export class ReasonDto { @IsString() @MinLength(10) @MaxLength(300) reason!:string; }
export class EndPaymentDto { @IsIn([false]) enabled!:boolean; }
export function equalParts(total:bigint,people:number){
 if(!Number.isInteger(people)||people<2||people>30||total<BigInt(people))throw Error('No se puede dividir este saldo en partes positivas.');
 const n=BigInt(people);return Array.from({length:people},(_,i)=>total/n+(BigInt(i)<total%n?1n:0n));
}
