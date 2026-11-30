import { Body, Controller, Delete, Get, Header, Injectable, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res, BadGatewayException, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { AdminSecurity, type AdminRequest } from './admin-security';
import { InventoryHttp } from '../menu/inventory-http.service';
class LoginDto { @IsString() @Matches(/^[a-zA-Z0-9._-]{3,64}$/) username!:string;@IsString() @MinLength(1) @MaxLength(128) password!:string; }
interface ResponseHeaders {setHeader:(name:string,value:string)=>void;}
@Controller('admin/auth')
export class AdminAuthController {
  constructor(private readonly auth:AdminSecurity){}
  @Post('login') @Header('Cache-Control','no-store') async login(@Body() body:LoginDto,@Req() request:AdminRequest,@Res({passthrough:true}) response:ResponseHeaders){const result=await this.auth.login(body.username,body.password,request);response.setHeader('Set-Cookie',result.cookie);return result.session;}
  @Get('session') @Header('Cache-Control','no-store') session(@Req() request:AdminRequest){return this.auth.publicSession(request.admin!);}
  @Delete('session') @Header('Cache-Control','no-store') async logout(@Req() request:AdminRequest,@Res({passthrough:true}) response:ResponseHeaders){response.setHeader('Set-Cookie',await this.auth.logout(request));return {loggedOut:true};}
}
@Injectable()
export class AdminMenuHttp {
  constructor(private readonly config:ConfigService){}
  async request(method:string,path:string,body?:unknown){
    try{const response=await fetch(new URL(path,this.config.getOrThrow<string>('MENU_SERVICE_URL')),{method,redirect:'error',signal:AbortSignal.timeout(5000),headers:{Authorization:'Bearer '+this.config.getOrThrow<string>('MENU_ADMIN_API_KEY'),'Content-Type':'application/json'},...(body!==undefined?{body:JSON.stringify(body)}:{})});const payload:unknown=await response.json();if(!response.ok)throw new HttpException(payload as Record<string,unknown>,[400,401,403,404,409,429,503].includes(response.status)?response.status:502);return payload;}catch(error){if(error instanceof HttpException)throw error;throw new BadGatewayException('No se pudo consultar Menu Service.');}
  }
}
@Controller('admin')
export class AdminMenuProxyController {
  constructor(private readonly menu:AdminMenuHttp,private readonly inventory:InventoryHttp){}
  private query(query:Record<string,string>){return new URLSearchParams(query).toString();}
  @Get('products') @Header('Cache-Control','no-store') async products(@Query() query:Record<string,string>){return this.inventory.attach(await this.menu.request('GET','/admin/products?'+this.query(query)),true);}
  @Patch('products/:id/stock') async setStock(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){
    await this.menu.request('GET','/admin/products/'+id);
    return this.inventory.set(id,body);
  }
  @Post('products') createProduct(@Body() body:unknown){return this.menu.request('POST','/admin/products',body);}
  @Patch('products/:id') updateProduct(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){return this.menu.request('PATCH','/admin/products/'+id,body);}
  @Delete('products/:id') archiveProduct(@Param('id',new ParseUUIDPipe()) id:string){return this.menu.request('DELETE','/admin/products/'+id);}
  @Get('ingredients') @Header('Cache-Control','no-store')
  ingredients(){return this.menu.request('GET','/admin/ingredients');}
  @Post('ingredients')
  createIngredient(@Body() body:unknown){return this.menu.request('POST','/admin/ingredients',body);}
  @Patch('ingredients/:id')
  updateIngredient(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){return this.menu.request('PATCH','/admin/ingredients/'+id,body);}
  @Get('recipes') @Header('Cache-Control','no-store')
  recipes(){return this.menu.request('GET','/admin/recipes');}
  @Patch('recipes/:id')
  setRecipe(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){return this.menu.request('PATCH','/admin/recipes/'+id,body);}
  @Get('categories') @Header('Cache-Control','no-store') categories(@Query() query:Record<string,string>){return this.menu.request('GET','/admin/categories?'+this.query(query));}
  @Post('categories') createCategory(@Body() body:unknown){return this.menu.request('POST','/admin/categories',body);}
  @Patch('categories/:id') updateCategory(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:unknown){return this.menu.request('PATCH','/admin/categories/'+id,body);}
  @Delete('categories/:id') archiveCategory(@Param('id',new ParseUUIDPipe()) id:string){return this.menu.request('DELETE','/admin/categories/'+id);}
}
