import { and, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';

import hasOptedOut from '@/app/_notifications/utils/hasOptedOut';
import getPartnerUsers from '@/app/_privateClientOrders/data/getPartnerUsers';
import isCellarMemberPartner from '@/app/_privateClientOrders/data/isCellarMemberPartner';
import db from '@/database/client';
import {
  distributorWarehouseUpdates,
  privateClientOrderActivityLogs,
  privateClientOrderItems,
  privateClientOrders,
  settings,
} from '@/database/schema';
import logger from '@/utils/logger';

import deliverWarehouseEmail from './deliverWarehouseEmail';
import { PARTNER_SUMMARY_MODE_SETTING } from '../constants';
import buildPartnerSummaryEmail, { type PartnerSummaryOrder, type PartnerSummaryWine } from '../utils/buildPartnerSummaryEmail';
import gulfTime from '../utils/gulfTime';
import isSummaryTime from '../utils/isSummaryTime';

/**
 * When the summary goes live: Saturday 19 December 2026, 19:00 UAE (Kevin,
 * 18 Dec). Before it, Kevin gets the shadow copy, so he sees the first day
 * (Cru's 13 packed orders) before any partner does.
 */
const LIVE_FROM = new Date('2026-12-19T15:00:00Z');

/** Off, Kevin's inbox, or the partners. Live from LIVE_FROM unless the setting says off or shadow */
const getPartnerSummaryMode = async (): Promise<'off' | 'shadow' | 'live'> => {
  try {
    const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, PARTNER_SUMMARY_MODE_SETTING)).limit(1);
    if (row?.value === 'off' || row?.value === 'shadow') return row.value;
    return Date.now() >= LIVE_FROM.getTime() ? 'live' : 'shadow';
  } catch {
    return 'off';
  }
};

/** "Chateau Laroque … (1x)" and vintage 2022 → "Chateau Laroque … 2022" */
const wineName = (productName: string, vintage: string | null) => {
  const name = productName.replace(/\s*\(\d+x\)\s*$/i, '').trim();
  return vintage && !name.includes(vintage) ? `${name} ${vintage}` : name;
};

const boxLabel = (tier: string | null) => (tier ? `${tier.charAt(0).toUpperCase()}${tier.slice(1)} box` : null);

/**
 * The 17:00 end-of-day email to each trade partner whose PCOs the warehouse
 * packed, sent to the distributor, or saw arrive at the distributor since
 * its previous summary
 *
 * Read from the PCO activity the warehouse writes (advancePcoStockFromWarehouse),
 * so it reports exactly what moved the Stock panel. One email a day per
 * partner, Monday to Saturday, claimed before sending so overlapping cron runs
 * send one. Nothing on a day with nothing to report. Cellar members are left
 * out: their deliveries have their own notices.
 *
 * Goes to the partner's people, minus anyone who switched off the Daily
 * Warehouse Summary or order Status Updates in Settings > Notifications.
 *
 * @param now - The moment
 * @param options.resend - Send one partner's summary live now, as it stood at
 *   `now` (a summary that went to Kevin's shadow inbox instead): see
 *   adminSendPartnerSummaryNow. With `copy`, rebuild it for Kevin only: see
 *   adminSendPartnerSummaryCopy
 * @returns What happened this run
 */
const sendPartnerSummaries = async (
  now: Date = new Date(),
  options: {
    resend?: {
      partnerId: string;
      dedupeKey: string;
      /** Kevin's inbox only, logged as info so it never counts as a partner's summary */
      copy?: boolean;
      /** Leave out moves after this, to rebuild a summary as it was sent */
      until?: Date;
    };
  } = {},
) => {
  const { resend } = options;
  const result = { due: false, sent: 0, failed: 0, skipped: 0 };
  if (!resend && !isSummaryTime(now)) return result;
  result.due = true;

  const mode = resend ? (resend.copy ? 'shadow' : 'live') : await getPartnerSummaryMode();
  const today = gulfTime(now);
  const dayStart = new Date(Date.UTC(today.year, today.month, today.date, -4));
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' }).format(now);

  /*
    Each summary covers everything since that partner's previous one, not just
    today: work done after the 17:00 send, or on a Sunday, goes into the next
    summary instead of never being reported (Kevin, 18 Dec 2026). A partner's
    first summary starts at the beginning of today; nothing older than a week
    is carried.
  */
  const lookback = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const previous = await db
    .select({
      partnerId: distributorWarehouseUpdates.partnerId,
      at: sql<Date>`MAX(${distributorWarehouseUpdates.createdAt})`.mapWith((value) => new Date(value)),
    })
    .from(distributorWarehouseUpdates)
    .where(
      and(
        eq(distributorWarehouseUpdates.kind, 'partner_summary'),
        inArray(distributorWarehouseUpdates.status, ['sent', 'shadowed']),
        gte(distributorWarehouseUpdates.createdAt, lookback),
        // A resend covers what the summary it replaces covered
        resend ? lt(distributorWarehouseUpdates.createdAt, now) : undefined,
      ),
    )
    .groupBy(distributorWarehouseUpdates.partnerId);
  const coveredUntil = new Map(previous.map((row) => [row.partnerId, row.at]));

  const moves = await db
    .select({
      orderId: privateClientOrders.id,
      partnerId: privateClientOrders.partnerId,
      orderNumber: privateClientOrders.orderNumber,
      client: privateClientOrders.clientName,
      tier: privateClientOrders.subscriptionTier,
      newStatus: sql<string>`${privateClientOrderActivityLogs.metadata}->>'newStockStatus'`,
      at: privateClientOrderActivityLogs.createdAt,
    })
    .from(privateClientOrderActivityLogs)
    .innerJoin(privateClientOrders, eq(privateClientOrders.id, privateClientOrderActivityLogs.orderId))
    .where(
      and(
        eq(privateClientOrderActivityLogs.action, 'stock_status_bulk_updated'),
        sql`${privateClientOrderActivityLogs.metadata}->>'fromWarehouse' = 'true'`,
        gte(privateClientOrderActivityLogs.createdAt, lookback),
        ne(privateClientOrders.status, 'cancelled'),
      ),
    );

  // One entry per order, at the furthest stage it reached today
  const RANK: Record<string, PartnerSummaryOrder['stage']> = {
    at_cc_ready_for_dispatch: 'packed',
    in_transit_to_distributor: 'sent',
    at_distributor: 'arrived',
  };
  const ORDER: PartnerSummaryOrder['stage'][] = ['packed', 'sent', 'arrived'];
  const byPartner = new Map<string, Map<string, (typeof moves)[number] & { stage: PartnerSummaryOrder['stage'] }>>();
  for (const move of moves) {
    const stage = RANK[move.newStatus];
    if (!move.partnerId || !stage) continue;
    if (resend && move.partnerId !== resend.partnerId) continue;
    if (resend?.until && move.at > resend.until) continue;
    if (move.at <= (coveredUntil.get(move.partnerId) ?? dayStart)) continue;
    const orders = byPartner.get(move.partnerId) ?? new Map();
    const seen = orders.get(move.orderId);
    const furthest = seen && ORDER.indexOf(seen.stage) > ORDER.indexOf(stage) ? seen.stage : stage;
    orders.set(move.orderId, { ...move, stage: furthest });
    byPartner.set(move.partnerId, orders);
  }

  for (const [partnerId, orderMap] of byPartner) {
    if (await isCellarMemberPartner(partnerId)) continue;

    const [claimed] = await db
      .insert(distributorWarehouseUpdates)
      .values({
        dedupeKey: resend?.dedupeKey ?? `partner-summary:${partnerId}:${today.day}`,
        partnerId,
        kind: 'partner_summary',
        data: { orders: [] },
        sendAt: now,
        status: 'sending',
      })
      .onConflictDoNothing({ target: distributorWarehouseUpdates.dedupeKey })
      .returning({ id: distributorWarehouseUpdates.id });
    if (!claimed) continue;

    const finish = (set: Partial<typeof distributorWarehouseUpdates.$inferInsert>) =>
      db.update(distributorWarehouseUpdates).set({ ...set, updatedAt: new Date() }).where(eq(distributorWarehouseUpdates.id, claimed.id));

    if (mode === 'off') {
      await finish({ status: 'suppressed', sentMode: mode });
      continue;
    }

    const orderIds = [...orderMap.keys()];
    const items = await db
      .select({
        orderId: privateClientOrderItems.orderId,
        productName: privateClientOrderItems.productName,
        vintage: privateClientOrderItems.vintage,
        quantity: privateClientOrderItems.quantity,
        caseConfig: privateClientOrderItems.caseConfig,
      })
      .from(privateClientOrderItems)
      .where(inArray(privateClientOrderItems.orderId, orderIds));

    const bottlesBy = new Map<string, number>();
    const wineBy = new Map<string, { bottles: number; orders: Set<string> }>();
    for (const item of items) {
      const bottles = (item.quantity ?? 0) * (item.caseConfig || 1);
      bottlesBy.set(item.orderId, (bottlesBy.get(item.orderId) ?? 0) + bottles);
      const name = wineName(item.productName, item.vintage);
      const wine = wineBy.get(name) ?? { bottles: 0, orders: new Set<string>() };
      wine.bottles += bottles;
      wine.orders.add(item.orderId);
      wineBy.set(name, wine);
    }

    const orders: PartnerSummaryOrder[] = [...orderMap.values()]
      .map((o) => ({
        orderId: o.orderId,
        orderNumber: o.orderNumber ?? o.orderId,
        client: o.client?.trim() || null,
        box: boxLabel(o.tier),
        bottles: bottlesBy.get(o.orderId) ?? 0,
        stage: o.stage,
      }))
      .sort((a, b) => ORDER.indexOf(a.stage) - ORDER.indexOf(b.stage) || b.orderNumber.localeCompare(a.orderNumber));
    const wines: PartnerSummaryWine[] = [...wineBy].map(([name, w]) => ({ name, bottles: w.bottles, orders: w.orders.size }));

    const people = (await getPartnerUsers(partnerId)).filter(
      (person) => person.email && !hasOptedOut(person.notificationPreferences, ['warehouse_daily_summary', 'status_update']),
    );
    const recipients = [...new Map(people.map((p) => [p.email.trim().toLowerCase(), { email: p.email.trim(), name: p.name?.trim() || '' }])).values()];

    if (recipients.length === 0) {
      await finish({ status: 'skipped', sentMode: mode, error: 'Everyone has switched the summary off' });
      result.skipped += 1;
      continue;
    }

    const outcome = await deliverWarehouseEmail(
      (name) => buildPartnerSummaryEmail({ orders, wines, name, day }),
      recipients,
      mode,
    );
    await finish({
      status: resend?.copy && outcome.status !== 'failed' ? 'info' : outcome.status,
      sentMode: mode,
      sentTo: outcome.sentTo,
      sentAt: outcome.status === 'failed' ? null : new Date(),
      error: outcome.error,
      data: { orders: orders.map((o) => ({ orderId: o.orderId, label: o.orderNumber, reference: null, client: o.client })) },
    });
    if (outcome.status === 'failed') {
      result.failed += 1;
      logger.error('Partner warehouse summary failed', { partnerId, error: outcome.error });
    } else {
      result.sent += 1;
    }
  }

  return result;
};

export default sendPartnerSummaries;
