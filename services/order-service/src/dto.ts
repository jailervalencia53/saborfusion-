import {Type} from 'class-transformer';
import {ArrayMaxSize,ArrayMinSize,IsArray,IsIn,IsInt,IsOptional,IsString,IsUUID,Matches,Max,MaxLength,Min,ValidateNested} from 'class-validator';
export class ItemDto {
 @IsUUID() productId!:string;
 @IsInt() @Min(1) @Max(99) quantity!:number;
 @IsOptional() @IsString() @MaxLength(300) notes?:string;
}
export class QuoteDto {
 @IsIn(['DINE_IN','TAKEAWAY']) fulfillment!:'DINE_IN'|'TAKEAWAY';
 @IsOptional() @IsString() @MaxLength(300) notes?:string;
 @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ValidateNested({each:true}) @Type(()=>ItemDto) items!:ItemDto[];
}
export class CreateOrderDto extends QuoteDto { @Matches(/^[0-9a-f]{64}$/) quoteHash!:string; }
export class ChangeStatusDto { @IsIn(['ACCEPTED','PREPARING','READY','DELIVERED','CANCELLED']) status!:'ACCEPTED'|'PREPARING'|'READY'|'DELIVERED'|'CANCELLED'; }
