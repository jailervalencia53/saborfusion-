import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class TableSessionsClient {
  constructor(private readonly config: ConfigService) {}

  async openIds(): Promise<Set<string> | null> {
    const key = this.config.get<string>('TABLE_STAFF_SERVICE_KEY');
    if (!key) return null;
    try {
      const url = new URL('/internal/staff/tables', this.config.getOrThrow<string>('TABLE_SERVICE_URL'));
      const response = await fetch(url, {
        headers: {Authorization: 'Bearer ' + key}, redirect: 'error', signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error();
      const body = await response.json() as {data: {session: {id: string} | null}[]};
      if (!Array.isArray(body.data)) throw new Error();
      const open = new Set<string>();
      for (const {session} of body.data) {
        if (session === null) continue;
        if (!session || typeof session.id !== 'string') throw new Error();
        open.add(session.id);
      }
      return open;
    } catch {
      throw new ServiceUnavailableException('No se pudieron consultar las sesiones de mesa');
    }
  }
}
