import { CanActivate, ExecutionContext, ForbiddenException, HttpException, Injectable, OnModuleDestroy, Optional, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import {PersonalDirectory,type Person} from './personal-directory';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient } from 'redis';
const passwords = require('@saborfusion/admin-security') as { verifyPassword:(password:string,hash:string)=>Promise<boolean>;validHash:(hash:string)=>boolean };
export interface AdminRequest { method:string;originalUrl:string;ip?:string;headers:Record<string,string|undefined>;admin?:AdminSession; }
export interface AdminSession { username:string;role:'ADMIN';csrf:string;expiresAt:string;fingerprint:string;accountId?:string;accountVersion?:number; }
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const equal=(a:string,b:string)=>timingSafeEqual(Buffer.from(digest(a)),Buffer.from(digest(b)));
@Injectable()
export class AdminStore implements OnModuleDestroy {
  private client?:ReturnType<typeof createClient>;private connecting?:Promise<unknown>;
  constructor(private readonly config:ConfigService){}
  private key(value:string){return this.config.get('ADMIN_REDIS_PREFIX','sf:admin:')+value;}
  private async redis(){
    if(!this.client){this.client=createClient({socket:{host:this.config.get('REDIS_HOST','127.0.0.1'),port:Number(this.config.get('REDIS_PORT',6379)),connectTimeout:3000,reconnectStrategy:false},password:this.config.get<string>('REDIS_PASSWORD')});this.client.on('error',()=>{});}
    try{if(!this.client.isOpen){this.connecting??=this.client.connect().finally(()=>{this.connecting=undefined;});await this.connecting;}return this.client;}catch{throw new ServiceUnavailableException('El acceso administrativo no está disponible.');}
  }
  async get(key:string){try{return await (await this.redis()).get(this.key(key));}catch{throw new ServiceUnavailableException('No se pudo comprobar la sesión administrativa.');}}
  async set(key:string,value:string,ttl:number){await (await this.redis()).set(this.key(key),value,{EX:ttl});}
  async delete(key:string){await (await this.redis()).del(this.key(key));}
  async limit(key:string,max:number,seconds:number){
    const count=await (await this.redis()).eval('local n=redis.call("INCR",KEYS[1]); if n==1 then redis.call("EXPIRE",KEYS[1],ARGV[1]) end; return n',{keys:[this.key('limit:'+key)],arguments:[String(seconds)]});
    if(Number(count)>max)throw new HttpException('Demasiados intentos. Vuelve a intentarlo más tarde.',429);
  }
  async onModuleDestroy(){if(this.client?.isOpen)await this.client.quit().catch(()=>{});}
}
@Injectable()
export class AdminSecurity {
  private hashing=0;
  constructor(private readonly store:AdminStore,private readonly config:ConfigService,@Optional() private readonly directory?:PersonalDirectory){}
  private fingerprint(){return digest(this.config.get('ADMIN_USERNAME','admin')+':'+this.config.get('ADMIN_PASSWORD_HASH',''));}
  private token(request:AdminRequest){const value=request.headers.cookie?.split(';').map(part=>part.trim()).find(part=>part.startsWith('sf_admin_session='))?.slice(17);if(!value||! /^[a-f0-9]{64}$/.test(value))throw new UnauthorizedException('Inicia sesión como administrador.');return value;}
  private sessionKey(token:string){return 'session:'+digest(token);}
  cookie(token:string,maxAge:number){return `sf_admin_session=${token}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${this.config.get('ADMIN_COOKIE_SECURE',false)?'; Secure':''}`;}
  origin(request:AdminRequest){
    const origins=this.config.get<string>('ADMIN_ALLOWED_ORIGINS','http://127.0.0.1:5173,http://localhost:5173').split(',').map(value=>value.trim());
    if(!request.headers.origin||!origins.includes(request.headers.origin)||request.headers['x-admin-request']!=='1')throw new ForbiddenException('Origen o protección CSRF inválidos.');
    const upload=request.method==='POST'&&request.originalUrl?.split('?')[0]==='/api/admin/images/upload'&&request.headers['content-type']?.startsWith('multipart/form-data;');
    if(!upload&&request.method!=='DELETE'&&!request.headers['content-type']?.startsWith('application/json'))throw new ForbiddenException('Se requiere JSON.');
  }
  async session(request:AdminRequest){
    const raw=await this.store.get(this.sessionKey(this.token(request)));let value:AdminSession;
    try{value=JSON.parse(raw||'null') as AdminSession;}catch{throw new UnauthorizedException();}
    const named=!!value?.accountId&&!!this.directory?.enabled;
    if(!value||value.role!=='ADMIN'||(!named&&(this.directory?.enabled||value.username!==this.config.get('ADMIN_USERNAME','admin')||value.fingerprint!==this.fingerprint()))||!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now()||!/^[a-f0-9]{64}$/.test(value.csrf))throw new UnauthorizedException('Tu sesión administrativa venció.');
    if(named&&!await this.directory!.valid(value.accountId!,value.accountVersion!,'ADMIN'))throw new UnauthorizedException('Tu contraseña cambió. Vuelve a ingresar.');
    return value;
  }
  async login(username:string,password:string,request:AdminRequest,person?:Person){
    await this.store.limit('login-ip:'+digest(request.ip||'unknown'),10,900);
    await this.store.limit('login-account:'+digest(username.toLowerCase()),10,900);
    if(this.directory?.enabled&&!person){if(this.hashing>=2)throw new HttpException('Reintenta en unos segundos.',429);this.hashing++;try{person=await this.directory.verify('ADMIN',password,username);}finally{this.hashing--;}}
    const hash=this.config.get<string>('ADMIN_PASSWORD_HASH','');
    if(!person&&!passwords.validHash(hash))throw new ServiceUnavailableException('Inicializa la cuenta mediante npm run admin:init.');
    if(this.hashing>=2)throw new HttpException('El acceso está ocupado. Reintenta en unos segundos.',429);
    let valid=!!person;if(!person){this.hashing++;try{valid=await passwords.verifyPassword(password,hash);}finally{this.hashing--;}}
    if(!valid||!person&&!equal(username,this.config.get('ADMIN_USERNAME','admin')))throw new UnauthorizedException('Usuario o contraseña incorrectos.');
    // Evita fijación de sesión y elimina una sesión previa del mismo navegador.
    try{await this.store.delete(this.sessionKey(this.token(request)));}catch(error){if(!(error instanceof UnauthorizedException))throw error;}
    const token=randomBytes(32).toString('hex'),ttl=Number(this.config.get('ADMIN_SESSION_TTL_SECONDS',7200));
    const value:AdminSession={username:person?.username??username,role:'ADMIN',csrf:randomBytes(32).toString('hex'),expiresAt:new Date(Date.now()+ttl*1000).toISOString(),fingerprint:this.fingerprint(),...(person?{accountId:person.id,accountVersion:person.version}:{})};
    await this.store.set(this.sessionKey(token),JSON.stringify(value),ttl);return {cookie:this.cookie(token,ttl),session:this.publicSession(value)};
  }
  publicSession(value:AdminSession){return {username:value.username,role:value.role,csrf:value.csrf,expiresAt:value.expiresAt};}
  async logout(request:AdminRequest){await this.store.limit('logout:'+digest(request.ip||'unknown'),30,60);await this.store.delete(this.sessionKey(this.token(request)));return this.cookie('',0);}
}
@Injectable()
export class AdminSessionGuard implements CanActivate {
  constructor(private readonly security:AdminSecurity,private readonly config:ConfigService,@Optional() private readonly directory?:PersonalDirectory){}
  async canActivate(context:ExecutionContext){
    const request=context.switchToHttp().getRequest<AdminRequest>();let path:string;
    try{path=decodeURIComponent(request.originalUrl.split('?')[0]!).toLowerCase().replace(/\/+$/,'');}catch{throw new ForbiddenException('Ruta inválida.');}
    if(!/^\/api\/admin(?:\/|$)/.test(path)){
      const role=path.startsWith('/api/staff/')?'WAITER':path.startsWith('/api/kitchen/')?'KITCHEN':path.startsWith('/api/cashier/')?'CASHIER':null;
      if(this.directory?.enabled&&role&&request.headers.authorization?.startsWith('Bearer '))await this.directory.assertBearer(request.headers.authorization.slice(7),role);
      return true;
    }
    context.switchToHttp().getResponse<{setHeader:(name:string,value:string)=>void}>().setHeader('Cache-Control','no-store');
    if(!['GET','HEAD'].includes(request.method))this.security.origin(request);
    if(path==='/api/admin/auth/login'&&request.method==='POST')return true;
    const session=await this.security.session(request);request.admin=session;
    if(!['GET','HEAD'].includes(request.method)&&!equal(request.headers['x-csrf-token']||'',session.csrf))throw new ForbiddenException('Token CSRF inválido.');
    if(/^\/api\/admin\/tables\/[^/]+\/sessions(?:\/|$)/.test(path))throw new ForbiddenException('Gestiona las visitas desde el panel del mozo.');
    const key=path.startsWith('/api/admin/tables')?'TABLE_ADMIN_API_KEY':path.startsWith('/api/admin/orders')?'ORDER_MANAGER_API_KEY':'MENU_ADMIN_API_KEY';
    request.headers.authorization='Bearer '+this.config.get(key,'');return true;
  }
}
