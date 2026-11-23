import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { MenuHttpService } from './menu-http.service';

@Controller()
export class MenuController {
  constructor(private readonly menu: MenuHttpService) {}
  @Get('categories') categories(@Query() query: Record<string, unknown>) { return this.menu.get('/categories', query); }
  @Get('products') products(@Query() query: Record<string, unknown>) { return this.menu.get('/products', query); }
  @Get('products/:id') product(@Param('id', new ParseUUIDPipe()) id: string) { return this.menu.get(`/products/${encodeURIComponent(id)}`); }
}
