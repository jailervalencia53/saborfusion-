import type { ConfigService } from '@nestjs/config';
import { normalize, type MenuProduct } from './policy';

const periods = {
  day: 'hoy', yesterday: 'ayer', week: 'esta semana', lastWeek: 'la semana pasada',
  month: 'este mes', lastMonth: 'el mes pasado', all: 'en todo el historial',
} as const;
type Period = keyof typeof periods;
type RankingKind = 'most' | 'least' | 'unsold' | 'ratings';
interface RankingRequest { kinds: RankingKind[]; period: Period | null }
type Rating = NonNullable<MenuProduct['rating']>;

function periodOf(text: string): Period | null {
  if (/\b(?:todo el historial|desde el inicio|historico|de todos los tiempos)\b/.test(text)) return 'all';
  if (/\b(?:ayer)\b/.test(text)) return 'yesterday';
  if (/\b(?:hoy|(?:del|el) dia)\b/.test(text)) return 'day';
  if (/\bsemana (?:pasada|anterior)\b/.test(text)) return 'lastWeek';
  if (/\bsemana\b/.test(text)) return 'week';
  if (/\bmes (?:pasado|anterior)\b/.test(text)) return 'lastMonth';
  if (/\bmes\b/.test(text)) return 'month';
  return null;
}

export function rankingRequest(message: string, history: string[] = []): RankingRequest | null {
  const text = normalize(message).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const period = periodOf(text);
  const kinds: RankingKind[] = [];
  const sales = /\b(?:vend\w+|ventas?|comprad\w+|piden|pidieron|se pide)\b/.test(text);
  if ((sales && /\b(?:mas|mayores?|top)\b/.test(text)) || /\b(?:mas (?:populares?|pedid[oa]s?)|popularidad)\b/.test(text)) kinds.push('most');
  if ((sales && /\b(?:menos|menores?|pocas?|peores?)\b/.test(text)) || /\bmenos pedid[oa]s?\b/.test(text)) kinds.push('least');
  if (/\b(?:sin ventas|ninguna venta|cero ventas|no (?:se )?(?:(?:ha|han) )?(?:vend\w+|pidieron)|nadie (?:los? )?(?:pide|pidio))\b/.test(text)) kinds.push('unsold');
  if (/\b(?:resenas?|valoraciones?|opiniones?|puntuaciones?|calificaciones?|estrellas|valorad\w*|calificad\w*)\b/.test(text)) kinds.push('ratings');
  if (kinds.length) return { kinds, period };
  if (period && /^(?:y )?(?:(?:en|para|de|del) )?(?:hoy|ayer|(?:esta |la )?semana(?: pasada| anterior)?|(?:este |el )?mes(?: pasado| anterior)?|todo el historial)$/.test(text)) {
    const previous = history.at(-1);
    const prior = previous ? rankingRequest(previous) : null;
    if (prior) return { ...prior, period };
  }
  return null;
}

async function fetchRows(config: ConfigService, path: string, init?: RequestInit): Promise<unknown[] | null> {
  try {
    const url = new URL(path, config.get<string>('ORDER_SERVICE_URL', 'http://127.0.0.1:3003'));
    const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(2500) });
    if (!response.ok) return null;
    const body = await response.json() as { data: unknown };
    return Array.isArray(body?.data) ? body.data : null;
  } catch { return null; }
}

function readMap<T>(rows: unknown[] | null, ids: string[], parse: (row: Record<string, unknown>) => T | undefined): Map<string, T> | null {
  if (!rows) return null;
  const requested = new Set(ids);
  const result = new Map<string, T>();
  for (const row of rows) {
    if (!row || typeof row !== 'object') return null;
    const { productId } = row as { productId?: unknown };
    if (typeof productId !== 'string' || !requested.has(productId) || result.has(productId)) return null;
    const value = parse(row as Record<string, unknown>);
    if (value === undefined) return null;
    result.set(productId, value);
  }
  return result.size === requested.size ? result : null;
}

async function readSales(config: ConfigService, ids: string[], period: Period) {
  const key = config.get<string>('BILLING_ADMIN_SERVICE_KEY');
  if (!key) return null;
  const rows = await fetchRows(config, '/internal/billing/assistant/sales', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key, 'X-Billing-Actor': 'assistant', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids, period }),
  });
  return readMap(rows, ids, row => typeof row.quantity === 'number' && Number.isSafeInteger(row.quantity) && row.quantity >= 0 ? row.quantity : undefined);
}

export async function readRatings(config: ConfigService, ids: string[], period: Period = 'all'): Promise<Map<string, Rating | null> | null> {
  const batches: string[][] = [];
  for (let offset = 0; offset < ids.length; offset += 100) batches.push(ids.slice(offset, offset + 100));
  const results = await Promise.all(batches.map(async batch => {
    const params = new URLSearchParams({ ids: batch.join(','), ...(period === 'all' ? {} : { period }) });
    const rows = await fetchRows(config, '/reviews/products?' + params);
    return readMap(rows, batch, row => {
      if (row.count === 0 && row.average === null) return null;
      if (typeof row.count !== 'number' || !Number.isSafeInteger(row.count) || row.count < 1 ||
        typeof row.average !== 'number' || !Number.isFinite(row.average) || row.average < 1 || row.average > 5) return undefined;
      return { average: row.average, count: row.count };
    });
  }));
  if (results.some(result => result === null)) return null;
  return new Map(results.flatMap(result => [...(result ?? [])]));
}

const number = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 2 });
const countLabel = (quantity: number, singular: string, plural: string) => number.format(quantity) + ' ' + (quantity === 1 ? singular : plural);
const title = (product: MenuProduct) => (product.name.length > 85 ? product.name.slice(0, 84) + '…' : product.name) + (product.available ? '' : ' (agotado)');

export async function rankMenu(config: ConfigService, request: RankingRequest, products: MenuProduct[]) {
  if (!products.length) return { message: 'No encontré platos de la carta actual que coincidan con la consulta.', cards: [] };
  const ids = [...new Set(products.map(p => p.id))];
  const salesPeriod = request.period ?? 'month';
  const reviewPeriod = request.period ?? 'all';
  const [sales, ratings] = await Promise.all([
    request.kinds.some(kind => kind !== 'ratings') ? readSales(config, ids, salesPeriod) : null,
    request.kinds.includes('ratings') ? readRatings(config, ids, reviewPeriod) : null,
  ]);
  const messages: string[] = [];
  const cards = new Map<string, MenuProduct>();
  const compareNames = (a: MenuProduct, b: MenuProduct) => a.name.localeCompare(b.name, 'es') || a.id.localeCompare(b.id);
  const show = (heading: string, lines: MenuProduct[], detail: (p: MenuProduct) => string) => {
    messages.push(heading + '\n' + lines.slice(0, 3).map(p => '• ' + title(p) + detail(p)).join('\n'));
    for (const p of lines.slice(0, 3)) if (p.available && cards.size < 3) cards.set(p.id, { ...p, rating: ratings?.get(p.id) ?? null });
  };
  const most = request.kinds.includes('most'), least = request.kinds.includes('least'), unsold = request.kinds.includes('unsold');
  if (most || least || unsold) {
    if (!sales) messages.push('No pude verificar las ventas registradas. Vuelve a intentarlo en un momento.');
    else {
      const quantity = (p: MenuProduct) => sales.get(p.id)!;
      const detail = (p: MenuProduct) => ' · ' + countLabel(quantity(p), 'porción vendida', 'porciones vendidas');
      const sold = products.filter(p => quantity(p) > 0);
      const zero = products.filter(p => quantity(p) === 0).sort(compareNames);
      if (!sold.length) messages.push('No hay ventas confirmadas de estos platos ' + periods[salesPeriod] + '.');
      else {
        if (most) show('Platos más vendidos ' + periods[salesPeriod], [...sold].sort((a, b) => quantity(b) - quantity(a) || compareNames(a, b)), detail);
        if (least) show('Menos vendidos entre los que sí tuvieron ventas ' + periods[salesPeriod], [...sold].sort((a, b) => quantity(a) - quantity(b) || compareNames(a, b)), detail);
      }
      if (unsold || (least && zero.length && sold.length)) {
        if (zero.length) {
          const extra = zero.length > 3 ? ' y ' + countLabel(zero.length - 3, 'plato más', 'platos más') : '';
          messages.push('Sin ventas confirmadas ' + periods[salesPeriod] + '\n• ' + zero.slice(0, 3).map(title).join(', ') + extra + '.');
        } else messages.push('Todos los platos consultados tuvieron ventas confirmadas ' + periods[salesPeriod] + '.');
      }
    }
  }
  if (request.kinds.includes('ratings')) {
    if (!ratings) messages.push('No pude verificar las reseñas aprobadas. Vuelve a intentarlo en un momento.');
    else {
      const rated = products.flatMap(p => {
        const review = ratings.get(p.id);
        return review ? [{ ...p, rating: review }] : [];
      }).sort((a, b) => b.rating.average - a.rating.average || b.rating.count - a.rating.count || compareNames(a, b));
      const scope = reviewPeriod === 'all' ? '' : ' ' + periods[reviewPeriod];
      if (!rated.length) messages.push('No hay reseñas aprobadas de estos platos' + scope + '.');
      else show('Platos mejor valorados según las reseñas aprobadas' + scope, rated, p => {
        const review = ratings.get(p.id)!;
        return ' · ' + number.format(review.average) + '/5 · ' + countLabel(review.count, 'reseña', 'reseñas');
      });
    }
  }
  return { message: messages.join('\n\n'), cards: [...cards.values()] };
}
