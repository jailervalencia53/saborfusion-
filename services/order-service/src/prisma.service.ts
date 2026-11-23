import {Injectable,OnModuleInit,OnModuleDestroy} from '@nestjs/common';import {PrismaPg} from '@prisma/adapter-pg';import {PrismaClient} from './generated/prisma/client';import {databaseUrl} from './database-url';
@Injectable() export class PrismaService extends PrismaClient implements OnModuleInit,OnModuleDestroy {
 constructor(){super({adapter:new PrismaPg({connectionString:databaseUrl(),connectionTimeoutMillis:5000,max:8})});}
 async onModuleInit(){await this.$connect();} async onModuleDestroy(){await this.$disconnect();}
}
