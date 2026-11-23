import { CanActivate, ExecutionContext, Injectable, UnauthorizedException, HttpException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes,createHash,timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';
interface Request {headers:{authorization?:string};ip?:string}
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
export interface StaffSession {hash:string;expiresAt:number;role:'kitchen'}
@Injectable()
export class StaffAuth {
 readonly events=new EventEmitter();
 private readonly sessions=new Map<string,StaffSession>();
 private readonly attempts=new Map<string,{count:number;until:number}>();
 constructor(private readonly config:ConfigService){}
 login(key:string,ip:string){
  const now=Date.now();for(const [id,session] of this.sessions)if(session.expiresAt<=now)this.sessions.delete(id);
  for(const [address,attempt] of this.attempts)if(attempt.until<=now)this.attempts.delete(address);
  const attempt=this.attempts.get(ip)??{count:0,until:now+60000};attempt.count++;this.attempts.set(ip,attempt);
  if(attempt.count>10||this.attempts.size>1000||this.sessions.size>=1000)throw new HttpException('Demasiados intentos; espera un minuto',429);
  const expected=this.config.getOrThrow<string>('KITCHEN_STAFF_ACCESS_KEY');
  if(!timingSafeEqual(Buffer.from(hash(key)),Buffer.from(hash(expected))))throw new UnauthorizedException('Clave de cocina incorrecta');
  const token=randomBytes(32).toString('hex');const session:StaffSession={hash:hash(token),expiresAt:now+this.config.getOrThrow<number>('KITCHEN_SESSION_TTL_MINUTES')*60000,role:'kitchen'};
  this.sessions.set(session.hash,session);return {token,expiresAt:new Date(session.expiresAt).toISOString(),role:session.role};
 }
 verify(token:unknown){
  if(typeof token!=='string'||!/^[0-9a-f]{64}$/.test(token))throw new UnauthorizedException();
  const session=this.sessions.get(hash(token));if(!session||session.expiresAt<=Date.now()){if(session)this.sessions.delete(session.hash);throw new UnauthorizedException('Acceso de cocina vencido');}return session;
 }
 bearer(header:string|undefined){if(!header?.startsWith('Bearer '))throw new UnauthorizedException();return this.verify(header.slice(7));}
 revoke(header:string|undefined){const session=this.bearer(header);this.sessions.delete(session.hash);this.events.emit('revoked',session.hash);}
 allowedOrigin(origin:string|undefined){return !origin||this.config.getOrThrow<string>('KITCHEN_ALLOWED_ORIGINS').split(',').map(value=>value.trim()).includes(origin);}
}
@Injectable()
export class StaffGuard implements CanActivate {
 constructor(private readonly auth:StaffAuth){}
 canActivate(context:ExecutionContext){this.auth.bearer(context.switchToHttp().getRequest<Request>().headers.authorization);return true;}
}
