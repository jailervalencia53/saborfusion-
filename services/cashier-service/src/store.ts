import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Pool, type QueryResultRow } from 'pg';
@Injectable()
export class CashierStore implements OnModuleDestroy {
 readonly pool:Pool;
 constructor(config:ConfigService){this.pool=new Pool({...(config.get<string>('CASHIER_DATABASE_URL')?{connectionString:config.get<string>('CASHIER_DATABASE_URL')}:{host:config.getOrThrow('CASHIER_DB_HOST'),port:config.getOrThrow('CASHIER_DB_PORT'),user:config.getOrThrow('CASHIER_DB_USER'),password:config.getOrThrow('CASHIER_DB_PASSWORD'),database:config.getOrThrow('CASHIER_DB_NAME')}),connectionTimeoutMillis:4000,max:10});this.pool.on('error',()=>{});}
 query<T extends QueryResultRow>(sql:string,values:unknown[]=[]){return this.pool.query<T>(sql,values);}
 async ping(){await this.query('SELECT 1 FROM cashier_session LIMIT 1');}
 async insertEvent(id:string,type:string){const result=await this.query('INSERT INTO cashier_inbox(event_id,event_type) VALUES($1,$2) ON CONFLICT(event_id) DO NOTHING RETURNING position',[id,type]);return result.rows[0]?.position as string|undefined;}
 async onModuleDestroy(){await this.pool.end();}
}
