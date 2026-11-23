import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { IsInt, IsString, MaxLength, Min, MinLength } from 'class-validator';
interface Request {headers:{authorization?:string};ip?:string}
import { StaffAuth, StaffGuard } from './auth.service';
import { TicketsService } from './tickets.service';
import { ConsumerService } from './consumer.service';
class LoginDto {@IsString() @MinLength(32) @MaxLength(128) key!:string;}
class CommandDto {@IsInt() @Min(0) expectedVersion!:number;}
@Controller('kitchen/auth/session')
export class KitchenAuthController {
 constructor(private readonly auth:StaffAuth){}
 @Post() @Header('Cache-Control','no-store') login(@Body() body:LoginDto,@Req() request:Request){return this.auth.login(body.key,request.ip??'local');}
 @Delete() @UseGuards(StaffGuard) @HttpCode(204) logout(@Headers('authorization') header?:string){this.auth.revoke(header);}
}
@Controller('kitchen/tickets') @UseGuards(StaffGuard)
export class KitchenController {
 constructor(private readonly tickets:TicketsService,private readonly consumer:ConsumerService){}
 @Get() @Header('Cache-Control','no-store') async list(){return {...await this.tickets.list(),brokerConnected:this.consumer.connected};}
 @Post(':id/start') @HttpCode(200) @Header('Cache-Control','no-store') start(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:CommandDto){return this.tickets.change(id,'PREPARING',body.expectedVersion);}
 @Post(':id/ready') @HttpCode(200) @Header('Cache-Control','no-store') ready(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:CommandDto){return this.tickets.change(id,'READY',body.expectedVersion);}
}
