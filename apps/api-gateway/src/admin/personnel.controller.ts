import {Body,Controller,Get,Param,ParseUUIDPipe,Patch,Post,Req} from '@nestjs/common';
import {IsIn,IsString,Matches,MaxLength,MinLength} from 'class-validator';
import {PersonalDirectory,type PersonnelRole} from './personal-directory';
import type {AdminRequest} from './admin-security';
class PasswordDto {@IsString() @MinLength(14) @MaxLength(128) password!:string;}
class PersonDto extends PasswordDto {@Matches(/^[a-zA-Z0-9._-]{3,64}$/) username!:string;@IsIn(['ADMIN','WAITER','KITCHEN','CASHIER']) role!:PersonnelRole;}
@Controller('admin/personnel')
export class PersonnelController {
 constructor(private readonly directory:PersonalDirectory){}
 @Get() list(){return this.directory.list();}
 @Post() create(@Body() body:PersonDto,@Req() req:AdminRequest){return this.directory.create(body.username,body.role,body.password,req.admin!.username);}
 @Patch(':id/password') password(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:PasswordDto,@Req() req:AdminRequest){return this.directory.password(id,body.password,req.admin!.username);}
}
