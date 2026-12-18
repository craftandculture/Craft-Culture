import { and, eq, gte, inArray, ne, sql } from 'drizzle-orm';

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

/** Off, Kevin's inbox, or the partners. Shadow unless the setting says off or live */
const getPartnerSummaryMode = async (): Promise<'off' | 'shadow' | 'live'> => {
  try {
    const [row] = await db.select({ value: settings.value }).from(settings).where(eq(settings.key, PARTNER_SUMMARY_MODE_SETTING)).limit(1);
    return row?.value === 'off' || row?.value === 'live' ? row.value : 'shadow';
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
 * packed or sent to the distributor today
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
 * @returns What happened this run
 */
const sendPartnerSummaries = async (now: Date = new Date()) => {
  const result = { due: false, sent: 0, failed: 0, skipped: 0 };
  if (!isSummaryTime(now)) return result;
  result.due = true;

  const mode = await getPartnerSummaryMode();
  const today = gulfTime(now);
  const dayStart = new Date(Date.UTC(today.year, today.month, today.date, -4));
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Dubai' }).format(now);

  const moves = await db
    .select({
      orderId: privateClientOrders.id,
      partnerId: privateClientOrders.partnerId,
      orderNumber: privateClientOrders.orderNumber,
      client: privateClientOrders.clientName,
      tier: privateClientOrders.subscriptionTier,
      newStatus: sql<string>`${privateClientOrderActivityLogs.metadata}->>'newStockStatus'`,
    })
    .from(privateClientOrderActivityLogs)
    .innerJoin(privateClientOrders, eq(privateClientOrders.id, privateClientOrderActivityLogs.orderId))
    .where(
      and(
        eq(privateClientOrderActivityLogs.action, 'stock_status_bulk_updated'),
        sql`${privateClientOrderActivityLogs.metadata}->>'fromWarehouse' = 'true'`,
        gte(privateClientOrderActivityLogs.createdAt, dayStart),
        ne(privateClientOrders.status, 'cancelled'),
      ),
    );

  // One entry per order, at the furthest stage it reached today
  const byPartner = new Map<string, Map<string, (typeof moves)[number] & { sent: boolean }>>();
  for (const move of moves) {
    if (!move.partnerId) continue;
    const orders = byPartner.get(move.partnerId) ?? new Map();
    const seen = orders.get(move.orderId);
    const sent = move.newStatus === 'in_transit_to_distributor' || !!seen?.sent;
    orders.set(move.orderId, { ...move, sent });
    byPartner.set(move.partnerId, orders);
  }

  for (const [partnerId, orderMap] of byPartner) {
    if (await isCellarMemberPartner(partnerId)) continue;

    const [claimed] = await db
      .insert(distributorWarehouseUpdates)
      .values({
        dedupeKey: `partner-summary:${partnerId}:${today.day}`,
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
        stage: (o.sent ? 'sent' : 'packed') as PartnerSummaryOrder['stage'],
      }))
      .sort((a, b) => (a.stage === b.stage ? b.orderNumber.localeCompare(a.orderNumber) : a.stage === 'packed' ? -1 : 1));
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
      status: outcome.status,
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
