import { HttpException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { EventEmitter } from 'node:events';

const digest = (value: string) => createHash('sha256').update(value).digest();
export type StaffSession = { id: string; expiresAt: number; role: 'waiter' };

@Injectable()
export class WaiterAuth {
  readonly events = new EventEmitter();
  private readonly sessions = new Map<string, StaffSession>();
  private attempts = 0;
  private resetAt = 0;

  login(key: string) {
    const now = Date.now();
    if (now >= this.resetAt) { this.attempts = 0; this.resetAt = now + 60_000; }
    for (const [id, session] of this.sessions) if (session.expiresAt <= now) this.sessions.delete(id);
    if (this.attempts >= 30 || this.sessions.size >= 500) throw new HttpException('Demasiados intentos', 429);
    const expected = process.env.STAFF_ACCESS_KEY;
    if (!expected || !timingSafeEqual(digest(key), digest(expected))) {
      this.attempts++;
      throw new UnauthorizedException('Clave de mozos incorrecta');
    }
    const token = randomBytes(32).toString('hex');
    const session: StaffSession = {id: digest(token).toString('hex'), expiresAt: now + 8 * 60 * 60_000, role: 'waiter'};
    this.sessions.set(session.id, session);
    return {token, expiresAt: new Date(session.expiresAt), role: session.role};
  }

  verify(token: unknown) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new UnauthorizedException();
    const session = this.sessions.get(digest(token).toString('hex'));
    if (!session || session.expiresAt <= Date.now()) throw new UnauthorizedException('Sesión vencida');
    return session;
  }

  bearer(header?: string) { return this.verify(header?.startsWith('Bearer ') ? header.slice(7) : undefined); }

  logout(header?: string) {
    const {id} = this.bearer(header);
    this.sessions.delete(id);
    this.events.emit('logout', id);
  }
}
