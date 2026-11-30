import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AdminGuard } from './admin.guard';
import { CreateCategoryDto, CreateProductDto, PaginationDto, ProductQueryDto, UpdateCategoryDto, UpdateProductDto } from './dto';
import { MenuService } from './menu.service';
import { Matches } from 'class-validator';
class AutoImageDto { @Matches(/^\/images\/platos\/(?:[\w-]|%[\da-fA-F]{2})+\.(?:jpe?g|png|webp)$/i) imageUrl!:string; }

@Controller()
export class MenuController {
  constructor(private readonly menu: MenuService) {}
  @Get('categories') categories(@Query() query: PaginationDto) { return this.menu.categories(query); }
  @Get('products') products(@Query() query: ProductQueryDto) { return this.menu.products(query); }
  @Get('products/:id') product(@Param('id', new ParseUUIDPipe()) id: string) { return this.menu.product(id); }
}

@Controller('admin')
@UseGuards(AdminGuard)
export class AdminMenuController {
  constructor(private readonly menu: MenuService) {}
  @Get('categories') categories(@Query() query: PaginationDto) { return this.menu.categories(query, false); }
  @Get('categories/:id') category(@Param('id', new ParseUUIDPipe()) id: string) { return this.menu.category(id); }
  @Post('categories') createCategory(@Body() body: CreateCategoryDto) { return this.menu.createCategory(body); }
  @Patch('categories/:id') updateCategory(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateCategoryDto) { return this.menu.updateCategory(id, body); }
  @Delete('categories/:id') deleteCategory(@Param('id', new ParseUUIDPipe()) id: string) { return this.menu.deleteCategory(id); }
  @Get('beverage-ids') beverageIds() { return this.menu.beverageIds(); }
  @Get('products') products(@Query() query: ProductQueryDto) { return this.menu.products(query, false); }
  @Get('products/:id') product(@Param('id', new ParseUUIDPipe()) id: string) { return this.menu.product(id, false); }
  @Post('products') createProduct(@Body() body: CreateProductDto) { return this.menu.createProduct(body); }
  @Post('products/:id/image-auto') autoImage(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:AutoImageDto){return this.menu.associateImage(id,body.imageUrl);}
  @Patch('products/:id') updateProduct(@Param('id', new ParseUUIDPipe()) id: string, @Body() body: UpdateProductDto) { return this.menu.updateProduct(id, body); }
  @Delete('products/:id') deleteProduct(@Param('id', new ParseUUIDPipe()) id: string) { return this.menu.deleteProduct(id); }
}
