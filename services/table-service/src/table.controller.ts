import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import { Body, Controller, Delete, Get, Header, Headers, HttpCode, UnauthorizedException, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { CreateTableDto, ResolveQrDto, UpdateTableDto } from './dto';
import { TableService } from './table.service';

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
  @Get() @Header('Cache-Control', 'no-store') list() { return this.tables.list(); }
  @Post() create(@Body() body: CreateTableDto) { return this.tables.create(body); }
  @Get(':id') get(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.get(id); }
  @Patch(':id') update(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateTableDto) { return this.tables.update(id, body); }
  @Post(':id/qr') @Header('Cache-Control', 'no-store') qr(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.issueQr(id); }
  @Delete(':id/qr') revoke(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.revokeQr(id); }
  @Post(':id/sessions') open(@Param('id', new ParseUUIDPipe()) id: string) { return this.tables.openSession(id); }
  @Post(':id/sessions/:sessionId/close') @HttpCode(200) close(@Param('id', new ParseUUIDPipe()) id: string, @Param('sessionId', new ParseUUIDPipe()) sessionId: string) { return this.tables.closeSession(id, sessionId); }
}


@Controller('internal/staff/tables')
export class StaffTablesController {
  constructor(private readonly tables: TableService, private readonly config: ConfigService) {}

  @Get() @Header('Cache-Control', 'no-store')
  async list(@Headers('authorization') header?: string) {
    const key = this.config.get<string>('TABLE_STAFF_SERVICE_KEY');
    const hash = (value: string) => createHash('sha256').update(value).digest();
    if (!key || !header?.startsWith('Bearer ') || header.length > 256 || !timingSafeEqual(hash(key), hash(header.slice(7)))) {
      throw new UnauthorizedException();
    }
    const {data} = await this.tables.list();
    return {data: data.map(({id, number, label, capacity, status, active, sessions}) => ({
      id, number, label, capacity, status, active,
      session: sessions.find(session => session.status === 'OPEN') ?? null,
    }))};
  }
}
