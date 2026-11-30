import { Body, Controller, Header, HttpException, Post, Req, Res, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';
import { createHash } from 'node:crypto';
import { AdminSecurity, AdminStore, type AdminRequest } from '../admin/admin-security';
import { KitchenHttpService } from '../kitchen/kitchen.controller';
import { StaffHttpService } from './staff.controller';
import { CashierHttp } from './cashier.controller';
import {PersonalDirectory} from '../admin/personal-directory';

const passwords = require('@saborfusion/admin-security') as {
  validHash: (hash: string) => boolean;
  verifyPassword: (password: string, hash: string) => Promise<boolean>;
};
class PersonalLoginDto {
  @IsIn(['ADMIN', 'WAITER', 'KITCHEN','CASHIER']) role!: 'ADMIN' | 'WAITER' | 'KITCHEN' | 'CASHIER';
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}

@Controller('personal')
export class PersonalController {
  private hashing = 0;
  constructor(private readonly config: ConfigService, private readonly admin: AdminSecurity,
    private readonly store: AdminStore, private readonly staff: StaffHttpService,
    private readonly kitchen: KitchenHttpService,private readonly cashier:CashierHttp,private readonly directory:PersonalDirectory) {}

  @Post('login') @Header('Cache-Control', 'no-store')
  async login(@Body() body: PersonalLoginDto, @Req() request: AdminRequest,
    @Res({ passthrough: true }) response: { setHeader: (key: string, value: string) => void }) {
    // Same-origin JSON requests only; selecting a card never grants permissions.
    this.admin.origin(request);
    await this.store.limit('personal-login:' + createHash('sha256').update(request.ip || 'unknown').digest('hex'), 10, 900);
    if(this.hashing>=2)throw new HttpException('Acceso ocupado. Reintenta en unos segundos.',429);
    let person;
    if(this.directory.enabled){this.hashing++;try{person=await this.directory.verify(body.role,body.password);}finally{this.hashing--;}}
    if (body.role === 'ADMIN') {
      const result = await this.admin.login(person?.username??this.config.get<string>('ADMIN_USERNAME', 'admin'), body.password, request,person);
      response.setHeader('Set-Cookie', result.cookie);
      return { role: 'ADMIN', session: result.session };
    }
    const hash = this.config.get<string>({WAITER:'WAITER_PASSWORD_HASH',KITCHEN:'KITCHEN_PASSWORD_HASH',CASHIER:'CASHIER_PASSWORD_HASH'}[body.role], '');
    if (!person&&!passwords.validHash(hash)) throw new ServiceUnavailableException('Configura la contraseña de este rol con npm.cmd run personal:claves en el servidor.');
    if (this.hashing >= 2) throw new HttpException('Acceso ocupado. Reintenta en unos segundos.', 429);
    let valid = !!person;
    this.hashing++;
    try { if(!person)valid = await passwords.verifyPassword(body.password, hash); } finally { this.hashing--; }
    if (!valid) throw new UnauthorizedException('Contraseña incorrecta para el rol seleccionado.');
    // Exchange for the existing least-privilege session. Internal access keys never leave the server.
    const key = this.config.get<string>({WAITER:'STAFF_ACCESS_KEY',KITCHEN:'KITCHEN_STAFF_ACCESS_KEY',CASHIER:'CASHIER_ACCESS_KEY'}[body.role], '');
    if (!key) throw new ServiceUnavailableException('El acceso del personal no está configurado.');
    const session: unknown = body.role === 'WAITER'
      ? await this.staff.request('POST', '/staff/auth/session', undefined, { key })
      : body.role === 'CASHIER' ? await this.cashier.request('auth/session','POST',undefined,{key}) : await this.kitchen.request('POST', '/kitchen/auth/session', undefined, { key });
    if(person)await this.directory.bind(person,session as {token:string;expiresAt:string});
    // A shared browser entering as staff must not retain a previous administrator cookie.
    try { await this.admin.logout(request); }
    catch (error) { if (!(error instanceof UnauthorizedException)) throw error; }
    response.setHeader('Set-Cookie', this.admin.cookie('', 0));
    return { role: body.role, session };
  }
}
