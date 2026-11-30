import { Body, Controller, Delete, Get, Header, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, Matches, Max, Min, ValidateIf } from 'class-validator';
import { TableHttpService } from './table-http.service';

class ResolveQrDto { @Matches(/^[0-9a-f]{64}$/) token!: string; }
class QrCustomerDto { @Matches(/^[0-9a-f]{64}$/) qrToken!:string; @Matches(/^[0-9a-f]{64}$/) clientToken!:string; }
class GrantDto { @IsIn(['DINE_IN','TAKEAWAY']) fulfillment!: string; }
class QrStatusDto {@IsBoolean() active!:boolean;}
class CreateTableDto { @IsInt() @Min(1) @Max(999) number!: number; @IsInt() @Min(1) @Max(30) capacity!: number; }
const present = (_object: unknown, value: unknown): boolean => value !== undefined;
class UpdateTableDto {
  @ValidateIf(present) @IsInt() @Min(1) @Max(999) number?: number;
  @ValidateIf(present) @IsInt() @Min(1) @Max(30) capacity?: number;
  @ValidateIf(present) @IsBoolean() active?: boolean;
  @ValidateIf(present) @IsIn(['AVAILABLE','OUT_OF_SERVICE']) status?: string;
}
@Controller('tables')
export class TableProxyController {
  constructor(private readonly upstream: TableHttpService) {}
  @Post('customer-session') @HttpCode(200) @Header('Cache-Control','no-store')
  join(@Body() body:QrCustomerDto){return this.upstream.request('POST','/public/qr/customer-session',body);}
  @Post('resolve') @HttpCode(200) @Header('Cache-Control', 'no-store')
  resolve(@Body() body: ResolveQrDto) { return this.upstream.request('POST', '/public/qr/resolve', body); }
}
@Controller('admin/tables')
export class AdminTableProxyController {
  constructor(private readonly upstream: TableHttpService) {}
  @Post(':id/sessions/:sessionId/grants') @Header('Cache-Control','no-store') grant(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Body() body:GrantDto,@Headers('authorization') auth?:string){return this.upstream.request('POST',`/admin/tables/${id}/sessions/${sessionId}/grants`,body,auth);}
  @Post(':id/sessions/:sessionId/grants/revoke') revokeGrants(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Headers('authorization') auth?:string){return this.upstream.request('POST',`/admin/tables/${id}/sessions/${sessionId}/grants/revoke`,undefined,auth);}
  @Get() @Header('Cache-Control', 'no-store') list(@Headers('authorization') auth?: string) { return this.upstream.request('GET', '/admin/tables', undefined, auth); }
  @Post() create(@Body() body: CreateTableDto, @Headers('authorization') auth?: string) { return this.upstream.request('POST', '/admin/tables', body, auth); }
  @Get(':id') get(@Param('id', new ParseUUIDPipe()) id: string, @Headers('authorization') auth?: string) { return this.upstream.request('GET', `/admin/tables/${id}`, undefined, auth); }
  @Patch(':id') update(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateTableDto, @Headers('authorization') auth?: string) { return this.upstream.request('PATCH', `/admin/tables/${id}`, body, auth); }
  @Post(':id/qr') @Header('Cache-Control', 'no-store') qr(@Param('id', new ParseUUIDPipe()) id: string, @Headers('authorization') auth?: string) { return this.upstream.request('POST', `/admin/tables/${id}/qr`, undefined, auth); }
  @Patch(':id/qr/status') @Header('Cache-Control','no-store') qrStatus(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:QrStatusDto,@Headers('authorization') auth?:string){return this.upstream.request('PATCH',`/admin/tables/${id}/qr/status`,body,auth);}
  @Delete(':id/qr') revoke(@Param('id', new ParseUUIDPipe()) id: string, @Headers('authorization') auth?: string) { return this.upstream.request('DELETE', `/admin/tables/${id}/qr`, undefined, auth); }
  @Post(':id/sessions') open(@Param('id', new ParseUUIDPipe()) id: string, @Headers('authorization') auth?: string) { return this.upstream.request('POST', `/admin/tables/${id}/sessions`, undefined, auth); }
  @Post(':id/sessions/:sessionId/close') @HttpCode(200) close(@Param('id', new ParseUUIDPipe()) id: string, @Param('sessionId', new ParseUUIDPipe()) sessionId: string, @Headers('authorization') auth?: string) { return this.upstream.request('POST', `/admin/tables/${id}/sessions/${sessionId}/close`, undefined, auth); }
}
