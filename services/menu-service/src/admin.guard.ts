import { CanActivate, ExecutionContext, Injectable, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';

@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    if (!this.config.get<boolean>('MENU_ADMIN_ENABLED')) throw new NotFoundException();
    const request = context.switchToHttp().getRequest<{ headers: { authorization?: string } }>();
    const authorization = request.headers.authorization;
    const key = this.config.get<string>('MENU_ADMIN_API_KEY');
    if (!key || !authorization?.startsWith('Bearer ')) throw new UnauthorizedException();
    const hash = (value: string): Buffer => createHash('sha256').update(value).digest();
    if (!timingSafeEqual(hash(authorization.slice(7)), hash(key))) throw new UnauthorizedException();
    return true;
  }
}
