import { BadRequestException,Body,ConflictException,Controller,Get,Header,Headers,HttpException,Injectable,OnModuleDestroy,OnModuleInit,Param,ParseUUIDPipe,Post,Query,UnauthorizedException } from '@nestjs/common';
import { IsIn,IsInt,IsOptional,IsString,Matches,MaxLength,Min,isUUID } from 'class-validator';
import { createHash,randomUUID,timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PoolClient } from 'pg';
import { NotificationStore } from './store';
import { CustomerSource,CustomerSocket,CustomerAccessError } from './customer-socket';
import { StaffSocket } from './socket';
import { WaiterAuth } from './auth';
export class NewAttention { @IsIn(['HELP','CUTLERY','NAPKINS','ORDER','WATER','OTHER']) reason!:string; @IsOptional() @IsString() @MaxLength(300) @Matches(/^[^\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]*$/u) comment?:string; }
export class AttentionChange { @IsIn(['ATTENDING','RESOLVED']) status!:string; @IsInt() @Min(0) expectedVersion!:number; }
interface Row {id:string;grant_id:string;session_id:string;table_id:string;table_number:number;reason:string;comment:string;status:string;version:number;created_at:Date;attended_at:Date|null;resolved_at:Date|null;request_hash:string;}
const safe=(r:Row)=>({id:r.id,tableNumber:r.table_number,reason:r.reason,comment:r.comment,status:r.status,version:r.version,createdAt:r.created_at,attendedAt:r.attended_at,resolvedAt:r.resolved_at,responseSeconds:r.attended_at?Math.round((r.attended_at.getTime()-r.created_at.getTime())/1000):null,resolutionSeconds:r.resolved_at?Math.round((r.resolved_at.getTime()-r.created_at.getTime())/1000):null});
@Injectable()
export class AttentionStore implements OnModuleInit,OnModuleDestroy {
 private timer?:NodeJS.Timeout;private busy=false;private stopping=false;
 constructor(private readonly db:NotificationStore,private readonly customers:CustomerSocket,private readonly staff:StaffSocket){}
 async onModuleInit(){await this.db.query(readFileSync(resolve(__dirname,'../migrations/202611290001_attention.sql'),'utf8'));this.timer=setInterval(()=>void this.flush(),1000);this.timer.unref();}
 async onModuleDestroy(){this.stopping=true;if(this.timer)clearInterval(this.timer);while(this.busy)await new Promise(r=>setTimeout(r,25));}
 private async event(tx:PoolClient,row:Row){await tx.query('INSERT INTO attention_outbox(id,request_id,version,grant_id) VALUES($1,$2,$3,$4)',[randomUUID(),row.id,row.version,row.grant_id]);}
 async flush(){if(this.busy||this.stopping)return;this.busy=true;try{await this.db.transaction(async tx=>{const {rows}=await tx.query<{id:string;request_id:string;version:number;grant_id:string}>('SELECT * FROM attention_outbox WHERE published_at IS NULL ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 20');for(const row of rows){const event={eventId:row.id,id:row.request_id,version:row.version};await this.customers.attention(row.grant_id,event);this.staff.attention(event);await tx.query('UPDATE attention_outbox SET published_at=now() WHERE id=$1',[row.id]);}});}catch{/* Persisted events are retried; HTTP synchronization remains available. */}finally{this.busy=false;}}
 async create(access:{grantId:string;diningSessionId:string;tableId:string;tableNumber:number},body:NewAttention,key:string){
  const comment=(body.comment??'').trim().normalize('NFC');const hash=createHash('sha256').update(JSON.stringify({reason:body.reason,comment})).digest('hex');
  const result=await this.db.transaction(async tx=>{
   await tx.query('SELECT pg_advisory_xact_lock(hashtextextended($1,14))',[access.diningSessionId]);
   const prior=await tx.query<Row>('SELECT * FROM customer_attention WHERE grant_id=$1 AND idempotency_key=$2',[access.grantId,key]);if(prior.rows[0]){if(prior.rows[0].request_hash!==hash)throw new ConflictException('La clave corresponde a otra solicitud.');return safe(prior.rows[0]);}
   const pending=await tx.query<Row>("SELECT * FROM customer_attention WHERE grant_id=$1 AND session_id=$2 AND status<>'RESOLVED' ORDER BY created_at LIMIT 1",[access.grantId,access.diningSessionId]);if(pending.rows[0]){if(pending.rows[0].reason===body.reason&&pending.rows[0].comment===comment)return safe(pending.rows[0]);throw new ConflictException('Ya tienes una solicitud pendiente. Espera su atención antes de enviar otra.');}
   const limit=await tx.query<{own:number;table_count:number}>("SELECT count(*) FILTER(WHERE grant_id=$1)::int AS own,count(*)::int AS table_count FROM customer_attention WHERE session_id=$2 AND created_at>now()-interval '1 minute'",[access.grantId,access.diningSessionId]);if(limit.rows[0]!.own>=2||limit.rows[0]!.table_count>=10)throw new HttpException('Espera un minuto antes de volver a solicitar atención.',429);
   const inserted=await tx.query<Row>('INSERT INTO customer_attention(id,grant_id,session_id,table_id,table_number,reason,comment,idempotency_key,request_hash) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *',[randomUUID(),access.grantId,access.diningSessionId,access.tableId,access.tableNumber,body.reason,comment,key,hash]);const row=inserted.rows[0]!;await this.event(tx,row);return safe(row);
  });void this.flush();return result;
 }
 async list(grantId?:string,sessionId?:string,before?:string,status?:string){
  if(before&&!isUUID(before))throw new BadRequestException('Cursor inválido.');if(status&&!['PENDING','ATTENDING','RESOLVED'].includes(status))throw new BadRequestException('Estado inválido.');
  // UUID cursor order is stable across reconnects; active requests are loaded separately.
  const rows=await this.db.query<Row>('SELECT * FROM customer_attention WHERE ($1::uuid IS NULL OR grant_id=$1) AND ($2::uuid IS NULL OR session_id=$2) AND ($3::uuid IS NULL OR (created_at,id)<(SELECT created_at,id FROM customer_attention WHERE id=$3)) AND ($4::text IS NULL OR status=$4) ORDER BY created_at DESC,id DESC LIMIT 101',[grantId??null,sessionId??null,before??null,status??null]);return {data:rows.rows.slice(0,100).map(safe),next:rows.rows.length>100?rows.rows[99]!.id:null};
 }
 async active(){const rows=await this.db.query<Row>("SELECT * FROM customer_attention WHERE status IN ('PENDING','ATTENDING') ORDER BY created_at LIMIT 500");return {data:rows.rows.map(safe),limit:500};}
 async change(id:string,body:AttentionChange,actor:string){const result=await this.db.transaction(async tx=>{const current=(await tx.query<Row>('SELECT * FROM customer_attention WHERE id=$1 FOR UPDATE',[id])).rows[0];if(!current)throw new HttpException('Solicitud no encontrada.',404);if(current.status===body.status)return safe(current);if(current.version!==body.expectedVersion||current.status==='RESOLVED'||current.status==='PENDING'&&body.status!=='ATTENDING')throw new ConflictException('El estado cambió. Actualiza la lista; primero marca Atendiendo.');const row=(await tx.query<Row>(`UPDATE customer_attention SET status=$2::varchar,version=version+1,attended_at=CASE WHEN $2::varchar='ATTENDING' THEN now() ELSE attended_at END,resolved_at=CASE WHEN $2::varchar='RESOLVED' THEN now() ELSE NULL END WHERE id=$1 RETURNING *`,[id,body.status])).rows[0]!;await tx.query('INSERT INTO attention_audit(id,request_id,actor,from_status,to_status) VALUES($1,$2,$3,$4,$5)',[randomUUID(),id,actor,current.status,row.status]);await this.event(tx,row);return safe(row);});void this.flush();return result;}
}
function bearer(auth?:string){if(!auth?.startsWith('Bearer ')||auth.length>256)throw new UnauthorizedException();return auth.slice(7);}
@Controller('attention')
export class CustomerAttentionController {
 constructor(private readonly store:AttentionStore,private readonly source:CustomerSource){}
 private async access(auth:string|undefined,intent:'READ'|'CREATE'){try{const access=await this.source.authorize(bearer(auth),undefined,intent);if(!isUUID(access.diningSessionId)||!isUUID(access.tableId)||!Number.isInteger(access.tableNumber))throw new CustomerAccessError(503);return access as {grantId:string;diningSessionId:string;tableId:string;tableNumber:number;expiresAt:string};}catch(e){if(e instanceof CustomerAccessError)throw new HttpException('El acceso de la visita no está disponible.',[401,403,404].includes(e.status)?401:503);throw e;}}
 @Get() @Header('Cache-Control','no-store') async list(@Headers('authorization') auth?:string,@Query('before') before?:string){const access=await this.access(auth,'READ');return {...await this.store.list(access.grantId,access.diningSessionId,before),expiresAt:access.expiresAt};}
 @Post() @Header('Cache-Control','no-store') async create(@Body() body:NewAttention,@Headers('authorization') auth?:string,@Headers('idempotency-key') key?:string){if(!isUUID(key))throw new BadRequestException('Idempotency-Key debe ser UUID.');return this.store.create(await this.access(auth,'CREATE'),body,key!);}
}
@Controller('staff/attention')
export class StaffAttentionController {
 constructor(private readonly store:AttentionStore,private readonly auth:WaiterAuth){}
 @Get() @Header('Cache-Control','no-store') list(@Headers('authorization') auth?:string){this.auth.bearer(auth);return this.store.active();}
 @Post(':id/status') @Header('Cache-Control','no-store') change(@Param('id',new ParseUUIDPipe()) id:string,@Body() body:AttentionChange,@Headers('authorization') auth?:string){return this.store.change(id,body,this.auth.bearer(auth).id);}
}
@Controller('internal/attention')
export class AdminAttentionController {
 constructor(private readonly store:AttentionStore){}
 @Get() @Header('Cache-Control','no-store') list(@Headers('authorization') auth?:string,@Query('before') before?:string,@Query('status') status?:string){const key=process.env.BILLING_ADMIN_SERVICE_KEY;const hash=(s:string)=>createHash('sha256').update(s).digest();if(!key||!timingSafeEqual(hash(key),hash(bearer(auth))))throw new UnauthorizedException();return this.store.list(undefined,undefined,before,status);}
}
