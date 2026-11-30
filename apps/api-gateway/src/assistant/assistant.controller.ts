import {Body,Controller,Header,Post,Req} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {ArrayMaxSize,IsArray,IsOptional,IsString,MaxLength,MinLength} from 'class-validator';
import {createHash} from 'node:crypto';
import {AdminStore} from '../admin/admin-security';
import {AssistantService} from './assistant.service';
export class AssistantDto{
 @IsString() @MinLength(1) @MaxLength(600) message!:string;
 @IsOptional() @IsArray() @ArrayMaxSize(4) @IsString({each:true}) @MaxLength(600,{each:true}) history?:string[];
}
@Controller('assistant')
export class AssistantController{
 constructor(private readonly service:AssistantService,private readonly store:AdminStore,private readonly config:ConfigService){}
 @Post('chat') @Header('Cache-Control','no-store')
 async chat(@Body() body:AssistantDto,@Req() request:{ip?:string}){await this.store.limit('assistant:'+createHash('sha256').update(request.ip??'unknown').digest('hex'),this.config.get<number>('ASSISTANT_RATE_LIMIT',20),60);return this.service.chat(body.message,body.history);}
}
