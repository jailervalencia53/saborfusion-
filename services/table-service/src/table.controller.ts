import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Body, Controller, Delete, Get, Header, Headers, HttpCode, UnauthorizedException, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { CreateTableDto, ResolveQrDto, UpdateTableDto,QrStatusDto } from './dto';
import { TableService } from './table.service';
import { IsInt, IsString,MaxLength, Max, Min,IsIn,IsOptional } from 'class-validator';
class ImportQrDto {@IsString() @MaxLength(2048) url!:string;}
class QrFormatDto {@IsOptional() @IsIn(['preview','files']) format?:'preview'|'files';}
class OpenWaiterSessionDto { @IsInt() @Min(1) @Max(30) guestCount!:number; }

@Controller('public/qr')
export class PublicTableController {
  constructor(private readonly tables: TableService) {}
  @Post('resolve') @HttpCode(200) @Header('Cache-Control', 'no-store')
  resolve(@Body() body: ResolveQrDto) { return this.tables.resolve(body.token); }
}
@Controller('admin/tables')
@UseGuards(AdminGuard)
export class AdminTableController {
  constructor(private readonly tables: TableService) {}
  @Get() @Header('Cache-Control', 'no-store') list() { return this.tables.adminList(); }
  @Post() create(@Body() body: CreateTableDto) { return this.tables.create(body); }
  @Get(':id') get(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.get(id,false); }
  @Patch(':id') update(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateTableDto) { return this.tables.update(id, body); }
  @Post(':id/qr') @Header('Cache-Control', 'no-store') qr(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.issueQr(id); }
  @Patch(':id/qr/status') @Header('Cache-Control','no-store') qrStatus(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:QrStatusDto){return this.tables.setQrActive(id,body.active);}
  @Get(':id/qr') @Header('Cache-Control','no-store') export(@Param('id',new ParseUUIDPipe()) id:string,@Query() query:QrFormatDto){return this.tables.exportedQr(id,query.format==='files');}
  @Post(':id/qr/archive') @Header('Cache-Control','no-store') archive(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:ImportQrDto){return this.tables.importQr(id,body.url);}
  @Delete(':id/qr') revoke(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.revokeQr(id); }
  @Post(':id/sessions') open(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.openSession(id); }
  @Post(':id/sessions/:sessionId/close') @HttpCode(200) close(@Param('id', new ParseUUIDPipe()) id: string, @Param('sessionId', new ParseUUIDPipe()) sessionId: string) { return this.tables.closeSession(id, sessionId); }
}


@Controller('internal/staff/tables')
export class StaffTablesController {
  constructor(private readonly tables: TableService, private readonly config: ConfigService) {}
  private authorize(header:string|undefined,write=false) {
    const key = this.config.get<string>(write?'TABLE_WAITER_SERVICE_KEY':'TABLE_STAFF_SERVICE_KEY');
    const hash = (value: string) => createHash('sha256').update(value).digest();
    if (!key || !header?.startsWith('Bearer ') || header.length > 256 || !timingSafeEqual(hash(key), hash(header.slice(7)))) {
      throw new UnauthorizedException();
    }
  }
  @Get() @Header('Cache-Control', 'no-store')
  async list(@Headers('authorization') header?: string) {
    this.authorize(header);
    const {data} = await this.tables.list();
    return {data: data.map(({id, number, label, capacity, status, active, qrActive, sessions}) => ({
      id, number, label, capacity, status, active, qrActive,
      session: sessions.find(session => session.status === 'OPEN') ?? null,
    }))};
  }
  @Post(':id/sessions') @Header('Cache-Control','no-store')
  open(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:OpenWaiterSessionDto,@Headers('authorization') header?:string){
    this.authorize(header,true);return this.tables.openSession(id,body.guestCount);
  }
  @Post(':id/sessions/:sessionId/close') @HttpCode(200) @Header('Cache-Control','no-store')
  close(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Headers('authorization') header?:string){
    this.authorize(header,true);return this.tables.closeSession(id,sessionId);
  }
  @Patch(':id/sessions/:sessionId/guests') @Header('Cache-Control','no-store')
  guests(@Param('id',new ParseUUIDPipe()) id:string,@Param('sessionId',new ParseUUIDPipe()) sessionId:string,@Body() body:OpenWaiterSessionDto,@Headers('authorization') header?:string){this.authorize(header,true);return this.tables.updateGuests(id,sessionId,body.guestCount);}
}
