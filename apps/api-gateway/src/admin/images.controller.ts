import {BadRequestException,Controller,Get,Header,Param,Post,Res,UploadedFile,UseInterceptors,NotFoundException} from '@nestjs/common';
import {FileInterceptor} from '@nestjs/platform-express';
import {mkdir,readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
const folder=()=>process.env.ADMIN_UPLOADS_DIR||resolve(process.cwd(),'data/menu-images');
@Controller('admin/images')
export class AdminImagesController {
 @Get() @Header('Cache-Control','no-store') async list(){await mkdir(folder(),{recursive:true});const files=await readdir(folder());const data=[];for(const file of files.filter(f=>/^[a-f0-9-]{36}\.webp$/.test(f))){let name='Imagen cargada';try{name=(JSON.parse(await readFile(resolve(folder(),file.replace('.webp','.json')),'utf8')) as {name:string}).name;}catch{/* image remains usable without optional display metadata */}data.push({url:'/api/media/'+file,name});}return {data};}
 @Post('upload') @Header('Cache-Control','no-store') @UseInterceptors(FileInterceptor('image',{limits:{fileSize:5*1024*1024,files:1,fields:0}}))
 async upload(@UploadedFile() file?:{buffer:Buffer;originalname:string}){
  if(!file?.buffer)throw new BadRequestException('Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.');
  let bytes:Buffer;try{const image=sharp(file.buffer,{limitInputPixels:16_000_000,animated:false,failOn:'error'}),metadata=await image.metadata();if(!['jpeg','png','webp'].includes(metadata.format??'')||(metadata.pages??1)>1)throw Error();bytes=await image.rotate().resize({width:1920,height:1920,fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer();}catch{throw new BadRequestException('La imagen no es válida. Usa JPG, PNG o WebP, sin animación y hasta 16 megapíxeles.');}
  await mkdir(folder(),{recursive:true});const id=randomUUID(),name=file.originalname.replace(/[\x00-\x1f]/g,'').slice(0,160)||'Imagen cargada';
  await writeFile(resolve(folder(),id+'.webp'),bytes,{flag:'wx',mode:0o600});await writeFile(resolve(folder(),id+'.json'),JSON.stringify({name}),{flag:'wx',mode:0o600});return {url:'/api/media/'+id+'.webp',name};
 }
}
@Controller('media')
export class MenuMediaController {
 @Get(':file') @Header('Cache-Control','public, max-age=31536000, immutable')
 async get(@Param('file') file:string,@Res() res:{setHeader:(k:string,v:string)=>void;send:(b:Buffer)=>void}){if(!/^[a-f0-9-]{36}\.webp$/.test(file))throw new NotFoundException();let bytes:Buffer;try{bytes=await readFile(resolve(folder(),file));}catch{throw new NotFoundException('Imagen no encontrada.');}res.setHeader('Content-Type','image/webp');res.setHeader('X-Content-Type-Options','nosniff');res.send(bytes);}
}
