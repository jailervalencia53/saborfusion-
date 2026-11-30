import {Controller,Get,Header,Param,ParseUUIDPipe,Query} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {TableHttpService} from '../tables/table-http.service';
@Controller('admin/qr')
export class AdminQrController {
 constructor(private readonly source:TableHttpService,private readonly config:ConfigService){}
 @Get(':id') @Header('Cache-Control','no-store') get(@Param('id',new ParseUUIDPipe()) id:string,@Query('format') format?:string){return this.source.request('GET',`/admin/tables/${id}/qr${format==='files'?'?format=files':''}`,undefined,'Bearer '+this.config.getOrThrow<string>('TABLE_ADMIN_API_KEY'));}
}
