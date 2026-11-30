import {BadRequestException,ConflictException,ForbiddenException,Injectable,OnModuleDestroy,OnModuleInit,ServiceUnavailableException,UnauthorizedException} from '@nestjs/common';
import {ConfigService} from '@nestjs/config';
import {createCipheriv,createDecipheriv,createHash,createHmac,randomBytes,randomUUID} from 'node:crypto';
import {Pool} from 'pg';
const passwords=require('@saborfusion/admin-security') as {hashPassword:(p:string)=>Promise<string>;verifyPassword:(p:string,h:string)=>Promise<boolean>;validHash:(h:string)=>boolean};
export type PersonnelRole='ADMIN'|'WAITER'|'KITCHEN'|'CASHIER';
export interface Person {id:string;username:string;role:PersonnelRole;active:boolean;version:number;configured:boolean;builtin:boolean}
type PersonRow=Person&{password_hash:string|null;lookup_key:string|null;source_hash:string|null};
const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
@Injectable()
export class PersonalDirectory implements OnModuleInit,OnModuleDestroy {
 private pool?:Pool;private timer?:NodeJS.Timeout;private revoking=false;
 constructor(private readonly config:ConfigService){}
 get enabled(){return !!this.config.get<string>('PERSONAL_DB_PASSWORD');}
 private db(){if(!this.pool)throw new ServiceUnavailableException('El directorio de personal no está disponible.');return this.pool;}
 private lookup(password:string){return createHmac('sha256',Buffer.from(this.config.getOrThrow<string>('PERSONAL_CREDENTIAL_KEY'),'hex')).update(password).digest('hex');}
 private public(row:PersonRow):Person{return {id:row.id,username:row.username,role:row.role,active:row.active,version:row.version,configured:passwords.validHash(row.password_hash||''),builtin:row.builtin};}
 private encrypt(token:string){const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(this.config.getOrThrow<string>('PERSONAL_CREDENTIAL_KEY'),'hex'),iv);const body=Buffer.concat([cipher.update(token,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),body]).toString('base64');}
 private decrypt(value:string){const bytes=Buffer.from(value,'base64'),cipher=createDecipheriv('aes-256-gcm',Buffer.from(this.config.getOrThrow<string>('PERSONAL_CREDENTIAL_KEY'),'hex'),bytes.subarray(0,12));cipher.setAuthTag(bytes.subarray(12,28));return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');}
 async onModuleInit(){
  if(!this.enabled)return;
  if(!/^[a-f0-9]{64}$/i.test(this.config.get<string>('PERSONAL_CREDENTIAL_KEY','')))throw new Error('PERSONAL_CREDENTIAL_KEY must be 32 random bytes in hex.');
  this.pool=new Pool({host:this.config.get('PERSONAL_DB_HOST','127.0.0.1'),port:Number(this.config.get('PERSONAL_DB_PORT',15432)),user:this.config.get('PERSONAL_DB_USER','personal_service'),password:this.config.get<string>('PERSONAL_DB_PASSWORD'),database:this.config.get('PERSONAL_DB_NAME','saborfusion_personal'),connectionTimeoutMillis:4000,max:8});this.pool.on('error',()=>{});
  await this.pool.query(`CREATE TABLE IF NOT EXISTS personnel_account(id uuid PRIMARY KEY,username varchar(64) NOT NULL UNIQUE,role varchar(12) NOT NULL CHECK(role IN ('ADMIN','WAITER','KITCHEN','CASHIER')),password_hash text,lookup_key char(64),source_hash text,active boolean NOT NULL DEFAULT true,builtin boolean NOT NULL DEFAULT false,version integer NOT NULL DEFAULT 1,created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),UNIQUE(role,lookup_key));
   CREATE TABLE IF NOT EXISTS personnel_binding(token_hash char(64) PRIMARY KEY,account_id uuid NOT NULL REFERENCES personnel_account(id),version integer NOT NULL,role varchar(12) NOT NULL,ciphertext text NOT NULL,expires_at timestamptz NOT NULL,revoked boolean NOT NULL DEFAULT false);
   CREATE TABLE IF NOT EXISTS personnel_audit(id uuid PRIMARY KEY,actor varchar(128) NOT NULL,subject uuid NOT NULL,action varchar(32) NOT NULL,created_at timestamptz NOT NULL DEFAULT now());`);
  for(const [role,username,key] of [['ADMIN',this.config.get<string>('ADMIN_USERNAME','admin'),'ADMIN_PASSWORD_HASH'],['WAITER','mozo','WAITER_PASSWORD_HASH'],['KITCHEN','cocina','KITCHEN_PASSWORD_HASH'],['CASHIER','caja','CASHIER_PASSWORD_HASH']] as const){
   const stored=this.config.get<string>(key,'');
   await this.pool.query('INSERT INTO personnel_account(id,username,role,password_hash,source_hash,builtin) VALUES($1,$2,$3,$4,$4,true) ON CONFLICT(username) DO NOTHING',[randomUUID(),username,role,stored||null]);
   await this.pool.query('UPDATE personnel_account SET password_hash=$2,source_hash=$2,lookup_key=NULL,version=version+1,updated_at=now() WHERE username=$1 AND builtin=true AND source_hash IS DISTINCT FROM $2',[username,stored||null]);
  }
  this.timer=setInterval(()=>void this.revokeStale(),30000);this.timer.unref();void this.revokeStale();
 }
 async list(){return {data:(await this.db().query<PersonRow>('SELECT * FROM personnel_account ORDER BY builtin DESC,role,username')).rows.map(row=>this.public(row))};}
 async verify(role:PersonnelRole,password:string,username?:string):Promise<Person>{
  const lookup=this.lookup(password);
  const result=await this.db().query<PersonRow>('SELECT * FROM personnel_account WHERE active AND role=$1 AND (lookup_key=$2 OR lookup_key IS NULL) AND ($3::text IS NULL OR username=$3) ORDER BY lookup_key NULLS LAST LIMIT 5',[role,lookup,username??null]);
  for(const person of result.rows){if(person.password_hash&&await passwords.verifyPassword(password,person.password_hash)){if(!person.lookup_key)await this.db().query('UPDATE personnel_account SET lookup_key=$2 WHERE id=$1 AND password_hash=$3',[person.id,lookup,person.password_hash]);return this.public(person);}}
  throw new UnauthorizedException('Contraseña incorrecta para el rol seleccionado.');
 }
 async valid(id:string,version:number,role:PersonnelRole){return !!(await this.db().query('SELECT 1 FROM personnel_account WHERE id=$1 AND version=$2 AND role=$3 AND active',[id,version,role])).rowCount;}
 private async uniquePassword(role:PersonnelRole,password:string,except?:string){
  const rows=(await this.db().query<PersonRow>('SELECT * FROM personnel_account WHERE active AND role=$1 AND lookup_key IS NULL AND ($2::uuid IS NULL OR id<>$2) LIMIT 5',[role,except??null])).rows;
  for(const row of rows)if(row.password_hash&&await passwords.verifyPassword(password,row.password_hash))throw new ConflictException('Elige una contraseña diferente para cada usuario del mismo rol.');
 }
 async create(username:string,role:PersonnelRole,password:string,actor:string){
  await this.uniquePassword(role,password);
  if((await this.db().query('SELECT count(*)::int AS n FROM personnel_account')).rows[0].n>=100)throw new ConflictException('Se alcanzó el límite de usuarios del restaurante.');
  const hashed=await passwords.hashPassword(password),id=randomUUID(),client=await this.db().connect();
  try{await client.query('BEGIN');const row=(await client.query<PersonRow>('INSERT INTO personnel_account(id,username,role,password_hash,lookup_key) VALUES($1,$2,$3,$4,$5) RETURNING *',[id,username,role,hashed,this.lookup(password)])).rows[0]!;await client.query('INSERT INTO personnel_audit(id,actor,subject,action) VALUES($1,$2,$3,$4)',[randomUUID(),actor,id,'CREATED']);await client.query('COMMIT');return this.public(row);}catch(error){await client.query('ROLLBACK');if((error as {code?:string}).code==='23505')throw new ConflictException('El usuario o la contraseña de este rol ya está en uso.');throw error;}finally{client.release();}
 }
 async password(id:string,password:string,actor:string){
  const existing=(await this.db().query<PersonRow>('SELECT * FROM personnel_account WHERE id=$1',[id])).rows[0];if(!existing)throw new BadRequestException('Usuario no encontrado.');await this.uniquePassword(existing.role,password,id);
  const hashed=await passwords.hashPassword(password),client=await this.db().connect();
  try{await client.query('BEGIN');const row=(await client.query<PersonRow>('UPDATE personnel_account SET password_hash=$2,lookup_key=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING *',[id,hashed,this.lookup(password)])).rows[0];if(!row)throw new BadRequestException('Usuario no encontrado.');await client.query('INSERT INTO personnel_audit(id,actor,subject,action) VALUES($1,$2,$3,$4)',[randomUUID(),actor,id,'PASSWORD_CHANGED']);await client.query('COMMIT');await this.revokeStale();return this.public(row);}catch(error){await client.query('ROLLBACK').catch(()=>{});if((error as {code?:string}).code==='23505')throw new ConflictException('Elige otra contraseña para este rol.');throw error;}finally{client.release();}
 }
 async bind(person:Person,session:{token:string;expiresAt:string}){await this.db().query('INSERT INTO personnel_binding(token_hash,account_id,version,role,ciphertext,expires_at) VALUES($1,$2,$3,$4,$5,$6)',[hash(session.token),person.id,person.version,person.role,this.encrypt(session.token),session.expiresAt]);}
 async assertBearer(token:string,role:PersonnelRole){const row=(await this.db().query<{account_id:string;version:number;role:PersonnelRole;revoked:boolean;expires_at:Date}>('SELECT account_id,version,role,revoked,expires_at FROM personnel_binding WHERE token_hash=$1',[hash(token)])).rows[0];if(row&&(row.revoked||row.role!==role||row.expires_at<=new Date()||!await this.valid(row.account_id,row.version,role)))throw new UnauthorizedException('La cuenta cambió. Vuelve a iniciar sesión.');}
 async revokeStale(){
  if(!this.pool||this.revoking)return;this.revoking=true;
  try{const rows=(await this.pool.query<{token_hash:string;role:Exclude<PersonnelRole,'ADMIN'>;ciphertext:string}>(`SELECT b.token_hash,b.role,b.ciphertext FROM personnel_binding b JOIN personnel_account a ON a.id=b.account_id WHERE NOT b.revoked AND (b.version<>a.version OR NOT a.active) LIMIT 50`)).rows;
   await Promise.all(rows.map(async row=>{try{const url=this.config.getOrThrow<string>({WAITER:'NOTIFICATION_SERVICE_URL',KITCHEN:'KITCHEN_SERVICE_URL',CASHIER:'CASHIER_SERVICE_URL'}[row.role]);const prefix=row.role==='WAITER'?'staff':row.role==='KITCHEN'?'kitchen':'cashier';const response=await fetch(new URL(`/${prefix}/auth/session`,url),{method:'DELETE',headers:{Authorization:'Bearer '+this.decrypt(row.ciphertext)},signal:AbortSignal.timeout(3000)});if(response.ok||response.status===401)await this.pool!.query('UPDATE personnel_binding SET revoked=true WHERE token_hash=$1',[row.token_hash]);}catch{/* Revoke on recovery; Gateway already rejects the old account version. */}}));
  }catch{/* Fail closed on guarded requests; retry revocation when storage is back. */}finally{this.revoking=false;}
 }
 async onModuleDestroy(){if(this.timer)clearInterval(this.timer);await this.pool?.end();}
}
