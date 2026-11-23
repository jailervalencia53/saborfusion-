import { CanActivate, ExecutionContext, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}
  canActivate(context: ExecutionContext): boolean {
    if (!this.config.get<boolean>('TABLE_ADMIN_ENABLED')) throw new NotFoundException();
    const header = context.switchToHttp().getRequest<{ headers: { authorization?: string } }>().headers.authorization;
    const key = this.config.get<string>('TABLE_ADMIN_API_KEY');
    if (!key || !header?.startsWith('Bearer ')) throw new UnauthorizedException();
    const digest = (value: string) => createHash('sha256').update(value).digest();
    if (!timingSafeEqual(digest(header.slice(7)), digest(key))) throw new UnauthorizedException();
    return true;
  }
}
