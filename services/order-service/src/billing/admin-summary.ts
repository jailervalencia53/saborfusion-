import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';
import { PrismaService } from '../prisma.service';

export function salesPeriods(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (key: string) => parts.find(part => part.type === key)!.value;
  const day = new Date(`${get('year')}-${get('month')}-${get('day')}T00:00:00-05:00`);
  const week = new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * 86400000);
  const month = new Date(`${get('year')}-${get('month')}-01T00:00:00-05:00`);
  return { day, week, month, earliest: new Date(Math.min(week.getTime(), month.getTime())), until: now };
}

export const reportPeriods = ['day', 'yesterday', 'week', 'lastWeek', 'month', 'lastMonth', 'all'] as const;
export type ReportPeriod = typeof reportPeriods[number];

export function reportWindow(period: ReportPeriod, now = new Date()) {
  const starts = salesPeriods(now);
  const yesterday = new Date(starts.day.getTime() - 86400000);
  const lastWeek = new Date(starts.week.getTime() - 7 * 86400000);
  const lastMonth = new Date(starts.month);
  lastMonth.setUTCMonth(lastMonth.getUTCMonth() - 1);
  if (period === 'all') return { lte: now };
  if (period === 'yesterday') return { gte: yesterday, lt: starts.day };
  if (period === 'lastWeek') return { gte: lastWeek, lt: starts.week };
  if (period === 'lastMonth') return { gte: lastMonth, lt: starts.month };
  return { gte: starts[period], lte: now };
}

type SalesPeriod = 'day' | 'week' | 'month';
interface RankedDish {
  period: SalesPeriod;
  productId: string;
  name: string;
  quantity: bigint;
  totalCents: bigint;
}

export interface DishSale { productId: string; name: string; quantity: number; totalCents: string }

function topDishesQuery(period: ReturnType<typeof salesPeriods>, beverageIds: string[]) {
  const excluded = beverageIds.length
    ? Prisma.sql`AND item."productId" NOT IN (${Prisma.join(beverageIds.map(id => Prisma.sql`${id}::uuid`))})`
    : Prisma.empty;
  return Prisma.sql`
    WITH periods(period, start_at, limit_rank) AS (
      VALUES ('day', ${period.day}::timestamptz, 1),
        ('week', ${period.week}::timestamptz, 1),
        ('month', ${period.month}::timestamptz, 5)
    ), sold AS (
      SELECT item."productId", item.name, item.id, item.quantity, item."subtotalCents", payment."paidAt"
      FROM "Checkout" payment
      JOIN "Order" sale ON sale.id = payment."orderId"
      JOIN "OrderItem" item ON item."orderId" = sale.id
      WHERE payment.status = 'PAID' AND sale.status <> 'CANCELLED'
        AND payment."paidAt" BETWEEN ${period.earliest} AND ${period.until}
        ${excluded}
    ), totals AS (
      SELECT periods.period, periods.limit_rank, sold."productId",
        (array_agg(sold.name ORDER BY sold."paidAt" DESC, sold.id DESC))[1] AS name,
        sum(sold.quantity) AS quantity,
        sum(sold."subtotalCents")::bigint AS "totalCents"
      FROM periods JOIN sold ON sold."paidAt" >= periods.start_at
      GROUP BY periods.period, periods.limit_rank, sold."productId"
    ), ranked AS (
      SELECT *, row_number() OVER (
        PARTITION BY period ORDER BY quantity DESC, "totalCents" DESC, "productId"
      ) AS rank
      FROM totals
    )
    SELECT period, "productId", name, quantity, "totalCents"
    FROM ranked WHERE rank <= limit_rank ORDER BY period, rank
  `;
}

@Injectable()
export class AdminSalesSummary {
  constructor(private readonly db: PrismaService) {}

  async quantities(ids: string[], period: ReportPeriod) {
    const rows = await this.db.orderItem.groupBy({
      by: ['productId'],
      where: {
        productId: { in: ids },
        order: { status: { not: 'CANCELLED' }, checkout: { is: { status: 'PAID', paidAt: reportWindow(period) } } },
      },
      _sum: { quantity: true },
    });
    const quantities = new Map(rows.map(row => [row.productId, row._sum.quantity ?? 0]));
    return { data: [...new Set(ids)].map(productId => ({ productId, quantity: quantities.get(productId) ?? 0 })) };
  }

  async get(beverageIds: string[] = [], now = new Date()) {
    const period = salesPeriods(now);
    return this.db.$transaction(async tx => {
      const where = { status: 'PAID' as const, paidAt: { gte: period.earliest, lte: period.until } };
      const singles = await tx.checkout.findMany({ where: { ...where, sharedCharge: null }, select: { totalCents: true, paidAt: true, method: true, settledMethod: true } });
      const parts = await tx.sharedPart.findMany({ where, select: { amountCents: true, paidAt: true, method: true } });
      const payments = [
        ...singles.map(p => ({ cents: p.totalCents, at: p.paidAt!, method: p.settledMethod ?? p.method })),
        ...parts.map(p => ({ cents: p.amountCents, at: p.paidAt!, method: p.method ?? 'UNKNOWN' })),
      ];
      const total = (from: Date) => payments.filter(p => p.at >= from).reduce((sum, p) => sum + p.cents, 0n).toString();
      const monthPayments = payments.filter(p => p.at >= period.month);
      const paidOrder = {
        status: { not: 'CANCELLED' as const },
        checkout: { is: { status: 'PAID' as const, paidAt: { gte: period.month, lte: period.until } } },
      };
      const fulfillment = await tx.order.groupBy({ by: ['fulfillment'], where: paidOrder, _count: { _all: true } });
      const ranked = await tx.$queryRaw<RankedDish[]>(topDishesQuery(period, beverageIds));
      const dish = (row: RankedDish): DishSale => ({
        productId: row.productId, name: row.name, quantity: Number(row.quantity), totalCents: row.totalCents.toString(),
      });
      const leader = (key: SalesPeriod): DishSale | null => {
        const first = ranked.find(row => row.period === key);
        return first ? dish(first) : null;
      };
      const fiveStars = await tx.customerReview.count({ where: { stars: 5, createdAt: { gte: period.month, lte: period.until } } });
      const methods = [...new Set(monthPayments.map(p => p.method))].map(method => {
        const matches = monthPayments.filter(p => p.method === method);
        return { method, count: matches.length, totalCents: matches.reduce((s, p) => s + p.cents, 0n).toString() };
      }).sort((a, b) => b.count - a.count || Number(BigInt(b.totalCents) - BigInt(a.totalCents)));
      return {
        todayCents: total(period.day), weekCents: total(period.week), monthCents: total(period.month), fiveStars,
        dineIn: fulfillment.find(f => f.fulfillment === 'DINE_IN')?._count._all ?? 0,
        takeaway: fulfillment.find(f => f.fulfillment === 'TAKEAWAY')?._count._all ?? 0,
        methods, bestSellers: ranked.filter(row => row.period === 'month').map(dish),
        topDishes: { day: leader('day'), week: leader('week'), month: leader('month') },
        timeZone: 'America/Lima', generatedAt: period.until.toISOString(),
        period: { day: period.day.toISOString(), week: period.week.toISOString(), month: period.month.toISOString() },
        note: 'Los importes suman pagos de demostración, incluidos los aportes parciales. El ranking cuenta porciones de pedidos pagados y vigentes. Las modalidades y reseñas se muestran para este mes.',
      };
    }, { isolationLevel: 'RepeatableRead' });
  }
}
