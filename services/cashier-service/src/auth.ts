import { CanActivate, ExecutionContext, HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash,randomBytes,timingSafeEqual } from 'node:crypto';
import { CashierStore } from './store';
export const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
export interface CashierSession {id:string;expiresAt:string;role:'cashier'}
@Injectable()
export class CashierAuth {
 private attempts=0;private resetAt=0;
 constructor(private readonly store:CashierStore,private readonly config:ConfigService){}
 async login(key:string){
  const now=Date.now();if(now>=this.resetAt){this.attempts=0;this.resetAt=now+60000;}
  if(++this.attempts>30)throw new HttpException('Demasiados intentos.',429);
  if(!timingSafeEqual(Buffer.from(digest(key)),Buffer.from(digest(this.config.getOrThrow<string>('CASHIER_ACCESS_KEY')))))throw new UnauthorizedException();
  const token=randomBytes(32).toString('hex'),id=digest(token),expiresAt=new Date(now+8*3600000).toISOString();
  await this.store.query('INSERT INTO cashier_session(id,expires_at) VALUES($1,$2)',[id,expiresAt]);return {token,expiresAt,role:'cashier' as const};
 }
 async verify(token:unknown):Promise<CashierSession>{
  if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))throw new UnauthorizedException('Acceso de caja inválido.');
  const id=digest(token),row=(await this.store.query<{expires_at:Date}>('SELECT expires_at FROM cashier_session WHERE id=$1 AND expires_at>now()',[id])).rows[0];
  if(!row)throw new UnauthorizedException('Acceso de caja vencido.');return {id,expiresAt:row.expires_at.toISOString(),role:'cashier'};
 }
 bearer(header?:string){return this.verify(header?.startsWith('Bearer ')?header.slice(7):undefined);}
 async logout(header?:string){const session=await this.bearer(header);await this.store.query('DELETE FROM cashier_session WHERE id=$1',[session.id]);return session;}
}
@Injectable()
export class CashierGuard implements CanActivate {
 constructor(private readonly auth:CashierAuth){}
 async canActivate(context:ExecutionContext){const req=context.switchToHttp().getRequest<{headers:{authorization?:string};cashier?:CashierSession}>();req.cashier=await this.auth.bearer(req.headers.authorization);return true;}
}
