import { and, desc, eq, ilike, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';

import db, { client } from '@/database/client';
import type { PrivateClientOrder } from '@/database/schema';
import {
  partners,
  privateClientContacts,
  privateClientOrders,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { DISTRIBUTOR_SKU_LOCKED_STATUSES, PCO_STAGES } from '../constants';
import { privateClientOrderStatusEnum } from '../schemas/getOrdersSchema';
import describeInvoicing from '../utils/describeInvoicing';
import pcoInvoicingReady from '../utils/pcoInvoicingReady';

const adminGetOrdersSchema = z.object({
  limit: z.number().min(1).max(100).default(20),
  cursor: z.number().default(0),
  search: z.string().optional(),
  status: privateClientOrderStatusEnum.optional(),
  partnerId: z.string().uuid().optional(),
  /** A pipeline stage: a group of statuses (see PCO_STAGES) */
  stage: z.enum(['review', 'verification', 'payment', 'fulfilment', 'delivered']).optional(),
  /** Orders with no change in 7 days */
  idle: z.boolean().optional(),
  /** Orders whose distributor needs a bundle SKU that isn't recorded yet */
  skuMissing: z.boolean().optional(),
  /**
   * Manual invoicing: `pending` — a delivered line still waits for its
   * invoice; `invoiced` — delivered lines all invoiced, none pending
   */
  invoice: z.enum(['pending', 'invoiced']).optional(),
  /** A distributor's orders, or 'unassigned' for orders with none */
  distributor: z.union([z.literal('unassigned'), z.string().uuid()]).optional(),
  /** One subscription box; a null variant means the box with no variant */
  box: z
    .object({
      tier: z.string(),
      caseSize: z.number().int().nullable(),
      variant: z.string().nullable(),
    })
    .optional(),
});

/**
 * Get all private client orders for admin view
 *
 * Admins can see all orders across all partners with filtering options.
 */
/** The order's distributor, joined alongside its partner */
const distributorPartner = alias(partners, 'distributor_partner');

const adminGetMany = wmsOperatorProcedure
  .input(adminGetOrdersSchema)
  .query(async ({ input, ctx }) => {
    // The shared warehouse login does not get clients' phone numbers or emails
    const isOperator = ctx.user.role !== 'admin';

    const { limit, cursor, search, status, partnerId, box, distributor, stage, skuMissing, idle, invoice } = input;
    const invoicingReady = await pcoInvoicingReady();

    // Build where conditions
    const conditions = [];

    if (status) {
      conditions.push(eq(privateClientOrders.status, status));
    }

    if (partnerId) {
      conditions.push(eq(privateClientOrders.partnerId, partnerId));
    }

    if (stage) {
      conditions.push(inArray(privateClientOrders.status, [...PCO_STAGES[stage]]));
    }

    if (idle) {
      conditions.push(sql`${privateClientOrders.updatedAt} < now() - interval '7 days'`);
    }

    if (skuMissing) {
      conditions.push(
        isNull(privateClientOrders.distributorSku),
        notInArray(
          privateClientOrders.status,
          DISTRIBUTOR_SKU_LOCKED_STATUSES as PrivateClientOrder['status'][],
        ),
        sql`${privateClientOrders.distributorId} IN (SELECT id FROM partners WHERE requires_order_sku)`,
      );
    }

    if (distributor) {
      conditions.push(
        distributor === 'unassigned'
          ? isNull(privateClientOrders.distributorId)
          : eq(privateClientOrders.distributorId, distributor),
      );
    }

    if (box) {
      conditions.push(
        eq(privateClientOrders.subscriptionTier, box.tier),
        box.caseSize === null
          ? isNull(privateClientOrders.subscriptionCaseSize)
          : eq(privateClientOrders.subscriptionCaseSize, box.caseSize),
        box.variant === null
          ? isNull(privateClientOrders.subscriptionVariant)
          : eq(privateClientOrders.subscriptionVariant, box.variant),
      );
    }

    if (invoice && invoicingReady) {
      conditions.push(
        invoice === 'pending'
          ? sql`EXISTS (SELECT 1 FROM pco_item_invoicing i WHERE i.order_id = ${privateClientOrders.id} AND i.status = 'pending')`
          : sql`EXISTS (SELECT 1 FROM pco_item_invoicing i WHERE i.order_id = ${privateClientOrders.id} AND i.status = 'invoiced')
                AND NOT EXISTS (SELECT 1 FROM pco_item_invoicing i WHERE i.order_id = ${privateClientOrders.id} AND i.status = 'pending')`,
      );
    }

    if (search) {
      conditions.push(
        or(
          ilike(privateClientOrders.orderNumber, `%${search}%`),
          ilike(privateClientOrders.clientName, `%${search}%`),
          ilike(privateClientOrders.clientEmail, `%${search}%`),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Get total count
    const [countResult] = await db
      .select({ count: sql<number>`count(*)` })
      .from(privateClientOrders)
      .where(whereClause);

    const totalCount = Number(countResult?.count ?? 0);

    // Get orders with pagination, including partner and client info
    const ordersList = await db
      .select({
        order: privateClientOrders,
        partner: {
          id: partners.id,
          businessName: partners.businessName,
          logoUrl: partners.logoUrl,
        },
        client: {
          id: privateClientContacts.id,
          cityDrinksVerifiedAt: privateClientContacts.cityDrinksVerifiedAt,
        },
        distributor: {
          id: distributorPartner.id,
          businessName: distributorPartner.businessName,
          distributorCode: distributorPartner.distributorCode,
        },
      })
      .from(privateClientOrders)
      .leftJoin(partners, eq(privateClientOrders.partnerId, partners.id))
      .leftJoin(
        distributorPartner,
        eq(privateClientOrders.distributorId, distributorPartner.id),
      )
      .leftJoin(
        privateClientContacts,
        eq(privateClientOrders.clientId, privateClientContacts.id),
      )
      .where(whereClause)
      .orderBy(desc(privateClientOrders.createdAt))
      .limit(limit)
      .offset(cursor);

    /*
      Manual-invoicing label per order on this page: lines on the order, and
      how many are delivered awaiting an invoice or invoiced.
    */
    const ids = ordersList.map((row) => row.order.id);
    const invoicingBy = new Map<string, ReturnType<typeof describeInvoicing>>();
    if (invoicingReady && ids.length > 0) {
      const counts = await client<{ orderId: string; lines: number; pending: number; invoiced: number }[]>`
        SELECT it.order_id AS "orderId",
               COUNT(*)::int AS lines,
               COUNT(*) FILTER (WHERE inv.status = 'pending')::int AS pending,
               COUNT(*) FILTER (WHERE inv.status = 'invoiced')::int AS invoiced
        FROM private_client_order_items it
        LEFT JOIN pco_item_invoicing inv ON inv.item_id = it.id
        WHERE it.order_id = ANY(${ids}::uuid[])
        GROUP BY it.order_id
      `;
      counts.forEach((c) => invoicingBy.set(c.orderId, describeInvoicing(c)));
    }

    /*
      Cases and single bottles per order. The stored case_count adds the two
      together, so the list counts them apart here (a case of 1 is a bottle).
    */
    const unitsBy = new Map<string, { cases: number; bottles: number }>();
    if (ids.length > 0) {
      const units = await client<{ orderId: string; cases: number; bottles: number }[]>`
        SELECT order_id AS "orderId",
               COALESCE(SUM(quantity) FILTER (WHERE COALESCE(case_config, 1) > 1), 0)::int AS cases,
               COALESCE(SUM(quantity) FILTER (WHERE COALESCE(case_config, 1) <= 1), 0)::int AS bottles
        FROM private_client_order_items
        WHERE order_id = ANY(${ids}::uuid[])
        GROUP BY order_id
      `;
      units.forEach((u) => unitsBy.set(u.orderId, { cases: u.cases, bottles: u.bottles }));
    }

    // Flatten the response
    const ordersWithPartner = ordersList.map((row) => ({
      ...row.order,
      ...(isOperator ? { clientEmail: null, clientPhone: null } : {}),
      partner: row.partner,
      client: row.client,
      distributor: row.distributor?.id ? row.distributor : null,
      invoicing: invoicingBy.get(row.order.id) ?? null,
      units: unitsBy.get(row.order.id) ?? null,
    }));

    const nextCursor = cursor + limit < totalCount ? cursor + limit : null;

    return {
      data: ordersWithPartner,
      meta: {
        totalCount,
        nextCursor,
        hasMore: nextCursor !== null,
      },
    };
  });

export default adminGetMany;
