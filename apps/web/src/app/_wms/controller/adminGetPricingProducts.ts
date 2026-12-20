import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  or,
  sql,
} from 'drizzle-orm';

import getEarmarkedShipmentItemIds from '@/app/_buying/data/getEarmarkedShipmentItemIds';
import db, { client } from '@/database/client';
import {
  logisticsShipmentItems,
  logisticsShipments,
  partners,
  privateClientOrderItems,
  privateClientOrders,
  wmsOwnerPricingSettings,
  wmsPricingChanges,
  wmsProductPricing,
  wmsStock,
  zohoSalesOrderItems,
  zohoSalesOrders,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import PRICE_LIST_RATES from '../constants/priceListRates';
import getStockValuationRows from '../data/getStockValuationRows';
import liveMandateAsks from '../data/liveMandateAsks';
import { getPricingProductsSchema } from '../schemas/pricingManagerSchema';
import inboundLineKey from '../utils/inboundLineKey';
import inboundLineOwner from '../utils/inboundLineOwner';
import inboundPricingGate from '../utils/inboundPricingGate';
import inboundPricingInput from '../utils/inboundPricingInput';
import inboundPricingSelect from '../utils/inboundPricingSelect';
import INBOUND_SHIPMENT_STATUSES from '../utils/inboundShipmentStatuses';
import invoicedImportMessage from '../utils/invoicedImportMessage';
import { pricingLotShipmentCost } from '../utils/lotShipmentCost';
import lwinPakKey from '../utils/lwinPakKey';
import onPriceListConditions from '../utils/onPriceListConditions';
import ownerPricingJoin, { ownerPriced, ownerReleasedAt } from '../utils/ownerPricingJoin';
import ownerPricingReady from '../utils/ownerPricingReady';
import pricePricingManagerRow from '../utils/pricePricingManagerRow';
import pricingManagerCostParts from '../utils/pricingManagerCostParts';
import pricingRowFlags, { isListedHolding } from '../utils/pricingRowFlags';
import stockPricingSelect from '../utils/stockPricingSelect';
import sumAcrossPricingRows from '../utils/sumAcrossPricingRows';

/**
 * Get products with stock and pricing data for the Pricing Manager page
 *
 * Returns paginated products with import/selling prices, plus the on-hand rows
 * the KPI tiles are summed from (priced on the page by pricePricingManagerRow,
 * like the table). Falls back to shipment landed cost when no explicit import
 * price exists.
 */
const adminGetPricingProducts = adminProcedure
  .input(getPricingProductsSchema)
  .query(async ({ input }) => {
    /* A wine several owners hold may be priced per owner; see ownerPricingJoin */
    const ownerReady = await ownerPricingReady();

    const {
      search,
      category,
      ownerId,
      priceFilter,
      priceFilters,
      includeInbound,
      includeSoldOut,
      sortBy,
      sortOrder,
      limit,
      offset,
    } = input;

    // Default hides sold-out SKUs (0 on hand); the "Sold (0 qty)" toggle relaxes
    // the qty>0 gate to >=0 (always true) so depleted lines show. KPI/summary
    // stay stock-on-hand only.
    const conditions = [
      includeSoldOut
        ? gte(sql`SUM(${wmsStock.quantityCases})`, 0)
        : gt(sql`SUM(${wmsStock.quantityCases})`, 0),
    ];
    const whereConditions = [
      includeSoldOut
        ? gte(wmsStock.quantityCases, 0)
        : gt(wmsStock.quantityCases, 0),
    ];

    /*
      Filters combine, because the useful questions are conjunctions.

      They were mutually exclusive, so "released but not on the price list" —
      the state that matters most, since it is released work a customer still
      cannot see — could not be asked at all. Contradictory pairs simply return
      nothing, which is the honest answer to a contradictory question.
    */
    const active = new Set(priceFilters ?? (priceFilter ? [priceFilter] : []));

    if (active.has('notReleased')) {
      // Still to do. Releasing is the last step of pricing a line, so its
      // absence is the most useful definition of "not finished".
      conditions.push(sql`MAX(${wmsProductPricing.pricingReleasedAt}) IS NULL`);
    }

    if (active.has('released')) {
      conditions.push(
        sql`MAX(${wmsProductPricing.pricingReleasedAt}) IS NOT NULL`,
      );
    }

    /*
      Filters that ask what a row's PRICE is (no cost, unpriced, below cost,
      on the price list) are answered over the priced rows, by the same
      function that prices them (pricePricingManagerRow, at the price list's
      rates) and the same tests (pricingRowFlags, isListedHolding). They were
      SQL with a model of their own — a typed import only, no logistics, a 0%
      In Bond default, and "listed" meaning released with a typed import — so
      the Pricing Manager counted 194 wines on the price list against the
      list's 409.
    */
    const PRICE_FILTERS = ['unpriced', 'lossMaking', 'noImport', 'onPriceList', 'notOnPriceList'] as const;
    const priceFiltered = PRICE_FILTERS.some((filter) => active.has(filter));

    /** Whether a row passes the price filters, from its flags and listed state */
    const passesPriceFilters = (
      flags: ReturnType<typeof pricingRowFlags>,
      listed: boolean,
    ) =>
      (!active.has('unpriced') || flags.unpriced) &&
      (!active.has('lossMaking') || flags.belowCost) &&
      (!active.has('noImport') || flags.noCost) &&
      (!active.has('onPriceList') || listed) &&
      (!active.has('notOnPriceList') || !listed);

    if (search) {
      whereConditions.push(
        or(
          ilike(wmsStock.productName, `%${search}%`),
          ilike(wmsStock.producer, `%${search}%`),
          ilike(wmsStock.lwin18, `%${search}%`),
        ),
      );
    }

    if (category) {
      if (category === 'Wine') {
        whereConditions.push(
          or(eq(wmsStock.category, 'Wine'), sql`${wmsStock.category} IS NULL`),
        );
      } else {
        whereConditions.push(eq(wmsStock.category, category));
      }
    }

    if (ownerId) {
      whereConditions.push(eq(wmsStock.ownerId, ownerId));
    }

    // Sort expression mapping
    const sortExpressions = {
      productName: sql`MAX(${wmsStock.productName})`,
      vintage: sql`MAX(${wmsStock.vintage})`,
      totalCases: sumAcrossPricingRows(wmsStock.quantityCases),
      importPrice: sql`MAX(${ownerPriced('importPricePerBottle')})`,
      sellingPrice: sql`MAX(${ownerPriced('sellingPricePerBottle')})`,
      margin: sql`CASE WHEN MAX(${ownerPriced('sellingPricePerBottle')}) > 0 AND MAX(${ownerPriced('importPricePerBottle')}) > 0 THEN (1 - MAX(${ownerPriced('importPricePerBottle')}) / MAX(${ownerPriced('sellingPricePerBottle')})) * 100 ELSE -999 END`,
    };

    const sortExpr = sortExpressions[sortBy];
    const orderFn = sortOrder === 'desc' ? desc : asc;

    /*
      Everything a row is priced from (stockPricingSelect) is selected by the
      table rows, the rows the KPI tiles are summed from, and the price lists.
      Separate selects drifted, and the tiles and the lists disagreed with the
      table.
    */

    const liveMandates = liveMandateAsks();

    const productQuery = db
      .select({
        lwin18: wmsStock.lwin18,
        /*
          One row per wine PER OWNER. The same wine held by two owners has two
          costs — Crurated's Montille and Ihab's arrived on different invoices
          at different prices — and one row could only show one of them.
        */
        ownerId: wmsStock.ownerId,
        ...stockPricingSelect,
        /** The shipment the pricing lot's invoice line is on, for the locked Import cell */
        lotShipmentNumber: sql<string | null>`(
          SELECT ls.shipment_number FROM logistics_shipments ls
          WHERE ls.id = (array_agg(ship.shipment_id ORDER BY ${wmsStock.receivedAt} DESC NULLS LAST))[1]
        )`,
        /** Some of it can be bought: a row passes onPriceListConditions */
        sellable: sql<boolean>`BOOL_OR(${and(...onPriceListConditions())})`,
        /** The highest live offer ask on its rows, which lists it without a cost */
        mandateAsk: sql<number | null>`MAX(${liveMandates.ask})`,
        /** When the wine was released, for "cost changed since released" */
        pricingReleasedAt: sql<Date | null>`MAX(${wmsProductPricing.pricingReleasedAt})`.mapWith(
          wmsProductPricing.pricingReleasedAt,
        ),
        productName: sql<string>`MAX(${wmsStock.productName})`,
        producer: sql<string | null>`MAX(${wmsStock.producer})`,
        vintage: sql<number | null>`MAX(${wmsStock.vintage})`,
        caseConfig: sql<number | null>`MAX(${wmsStock.caseConfig})`,
        bottleSize: sql<string | null>`MAX(${wmsStock.bottleSize})`,
        totalCases: sql<number>`${sumAcrossPricingRows(wmsStock.quantityCases)}::int`,
        // Owner(s) holding this SKU — drives the per-row owner badge in the
        // Pricing Manager. Usually one; ownerCount > 1 means the same lwin18 is
        // split across consignors (rare, but worth flagging visually).
        ownerNames: sql<string[]>`array_agg(DISTINCT ${wmsStock.ownerName})`,
        ownerCount: sql<number>`COUNT(DISTINCT ${wmsStock.ownerId})::int`,
        /*
          Who else holds this wine. A price set on one row of a wine several
          owners hold is that owner's alone; the screen names the others so
          nobody wonders whether theirs moved too.
        */
        otherHolders: sql<string[] | null>`(
          SELECT ARRAY_AGG(DISTINCT s2.owner_name ORDER BY s2.owner_name)
          FROM wms_stock s2
          WHERE ${lwinPakKey(sql`s2.lwin18`)} = ${lwinPakKey(sql`MAX(${wmsStock.lwin18})`)}
            AND s2.owner_id IS DISTINCT FROM ${wmsStock.ownerId}
            AND s2.quantity_cases > 0
        )`,
        /** Priced on its own row, apart from the other holders */
        ownPricing: sql<boolean>`BOOL_OR(opp.opp_id IS NOT NULL)`,
      })
      .from(wmsStock)
      .leftJoin(
        wmsProductPricing,
        sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${lwinPakKey(wmsStock.lwin18)}`,
      )
      .leftJoin(ownerPricingJoin(ownerReady), sql`true`)
      .leftJoin(
        wmsOwnerPricingSettings,
        eq(wmsOwnerPricingSettings.ownerId, wmsStock.ownerId),
      )
      .leftJoin(pricingLotShipmentCost, sql`true`)
      .leftJoin(liveMandates, eq(liveMandates.stockId, wmsStock.id))
      .where(and(...whereConditions))
      .groupBy(wmsStock.lwin18, wmsStock.ownerId)
      .having(and(...conditions))
      .orderBy(orderFn(sortExpr));

    /** A row as the price list prices it, and the price filters' view of it */
    const priceForFilters = (p: Awaited<typeof productQuery>[number]) => {
      const cost = pricingManagerCostParts(p);
      const priced = pricePricingManagerRow(
        {
          ...p,
          importPricePerBottle: cost.importPricePerBottle,
          systemLogistics: cost.systemLogistics,
        },
        PRICE_LIST_RATES,
      );

      return {
        flags: pricingRowFlags(priced),
        listed: isListedHolding(priced, p.sellable === true, p.mandateAsk),
      };
    };

    /*
      With a price filter on, every matching row is fetched and filtered here,
      then paged; without one the database pages as before.
    */
    const filteredProducts = priceFiltered
      ? (await productQuery).filter((p) => {
          const { flags, listed } = priceForFilters(p);
          return passesPriceFilters(flags, listed);
        })
      : null;
    const products = filteredProducts
      ? filteredProducts.slice(offset, offset + limit)
      : await productQuery.limit(limit).offset(offset);

    // Break landed cost into its parts: import (paid goods, ex-freight) + system
    // logistics (live group freight) + transfer + override. A stored manual
    // import price wins over the shipment product cost.
    // Last sold price/btl — the most recent realized sale across Zoho
    // (dispatched/delivered/invoiced) and PCO (delivered/distributor_paid),
    // matched pack-agnostically (LWIN7+vintage+size). Rate/price is per ordered
    // pack → ÷ pack for per-bottle.
    const pak = (l: string) => {
      const s = l.split('-');
      return `${s[0] ?? ''}-${s[1] ?? ''}-${s[3] ?? ''}`;
    };
    const wantedKeys = new Set(products.map((p) => pak(p.lwin18)));
    const lastSoldMap: Record<
      string,
      {
        pricePerBottle: number;
        ref: string;
        soldAt: Date | null;
        tier: 'B2B' | 'PC';
      }
    > = {};
    const isNewer = (a: Date | null, b: { soldAt: Date | null } | undefined) =>
      !b || (a != null && (b.soldAt == null || a > b.soldAt));
    /*
      The same, per owner: a sale whose stock line is known belongs to that
      line's owner. Montille Bourgogne Blanc is held by Crurated and Ihab, and
      both rows showed the one sale (SO-00200) whoever's bottles it was.
    */
    const lastSoldByOwner: typeof lastSoldMap = {};
    const record = (
      key: string,
      ownerOfSale: string | null,
      sale: (typeof lastSoldMap)[string],
    ) => {
      if (isNewer(sale.soldAt, lastSoldMap[key])) lastSoldMap[key] = sale;

      const ownKey = `${key}|${ownerOfSale ?? ''}`;

      if (ownerOfSale && isNewer(sale.soldAt, lastSoldByOwner[ownKey])) {
        lastSoldByOwner[ownKey] = sale;
      }
    };

    const zohoSold = await db
      .select({
        sku: zohoSalesOrderItems.sku,
        rate: zohoSalesOrderItems.rate,
        description: zohoSalesOrderItems.description,
        ref: zohoSalesOrders.salesOrderNumber,
        soldAt: zohoSalesOrders.updatedAt,
        ownerOfSale: sql<string | null>`(
          SELECT st.owner_id FROM wms_stock st WHERE st.id = ${zohoSalesOrderItems.stockId}
        )`,
      })
      .from(zohoSalesOrderItems)
      .innerJoin(
        zohoSalesOrders,
        eq(zohoSalesOrders.id, zohoSalesOrderItems.salesOrderId),
      )
      .where(
        and(
          // Realized sale: shipped, OR billed in Zoho (zoho_status='invoiced')
          or(
            inArray(zohoSalesOrders.status, ['dispatched', 'delivered']),
            eq(zohoSalesOrders.zohoStatus, 'invoiced'),
          ),
          gt(zohoSalesOrderItems.rate, 0),
        ),
      )
      .orderBy(desc(zohoSalesOrders.updatedAt));

    for (const r of zohoSold) {
      if (!r.sku) continue;
      const key = pak(r.sku);
      if (!wantedKeys.has(key)) continue;
      /*
        The pack is "6x75cl" (or "6 x 75cl") in the description, else the
        LWIN18's pack digits. A bare leading number is not a pack: it read
        "2019 Barolo …" as a 2019-bottle case and showed a last sale of
        cents a bottle.
      */
      const pack =
        Number(/\b(\d{1,2})\s*x\s*\d/i.exec(r.description ?? '')?.[1]) ||
        Number(r.sku.split('-')[2]) ||
        1;
      record(key, r.ownerOfSale, {
        pricePerBottle: Math.round((r.rate / pack) * 100) / 100,
        ref: r.ref,
        soldAt: r.soldAt,
        tier: 'B2B',
      });
    }

    const pcoSold = await db
      .select({
        lwin: privateClientOrderItems.lwin,
        priceCase: privateClientOrderItems.pricePerCaseUsd,
        caseConfig: privateClientOrderItems.caseConfig,
        ref: privateClientOrders.orderNumber,
        soldAt: privateClientOrders.updatedAt,
        ownerOfSale: sql<string | null>`(
          SELECT st.owner_id FROM wms_stock st
          WHERE st.id = ${privateClientOrderItems.sourceStockId}
        )`,
      })
      .from(privateClientOrderItems)
      .innerJoin(
        privateClientOrders,
        eq(privateClientOrders.id, privateClientOrderItems.orderId),
      )
      .where(
        and(
          inArray(privateClientOrders.status, [
            'delivered',
            'distributor_paid',
          ]),
          gt(privateClientOrderItems.pricePerCaseUsd, 0),
        ),
      )
      .orderBy(desc(privateClientOrders.updatedAt));

    for (const r of pcoSold) {
      if (!r.lwin) continue;
      const key = pak(r.lwin);
      if (!wantedKeys.has(key)) continue;
      const pack = r.caseConfig && r.caseConfig > 0 ? r.caseConfig : 1;
      record(key, r.ownerOfSale, {
        pricePerBottle: Math.round((r.priceCase / pack) * 100) / 100,
        ref: r.ref,
        soldAt: r.soldAt,
        tier: 'PC',
      });
    }

    /*
      Wines whose cost moved after they were released. Re-costing used to
      clear the release, but the price list never asks landed stock for one,
      so it took nothing off the list and only hid that the price had moved.
      The release now stays and the row says the cost changed, from the price
      history; without that table the flag is simply never raised.
    */
    const costChangedAt = new Map<string, Date>();
    const releasedKeys = products
      .filter((p) => p.pricingReleasedAt != null)
      .map((p) => pak(p.lwin18));

    if (releasedKeys.length > 0) {
      try {
        const [present] = await client<{ present: boolean }[]>`
          SELECT to_regclass('public.wms_pricing_changes') IS NOT NULL AS present
        `;

        if (present?.present) {
          const changed = await db
            .select({
              pakKey: wmsPricingChanges.pakKey,
              ownerId: wmsPricingChanges.ownerId,
              at: sql<Date>`MAX(${wmsPricingChanges.createdAt})`.mapWith(
                wmsPricingChanges.createdAt,
              ),
            })
            .from(wmsPricingChanges)
            .where(
              and(
                inArray(wmsPricingChanges.pakKey, [...new Set(releasedKeys)]),
                inArray(wmsPricingChanges.field, [
                  'importPricePerBottle',
                  'costOverridePerBottle',
                  'logisticsPerBottle',
                  'transferPricePerBottle',
                ]),
              ),
            )
            .groupBy(wmsPricingChanges.pakKey, wmsPricingChanges.ownerId);

          for (const row of changed) {
            const key = `${row.pakKey}|${row.ownerId ?? ''}`;
            costChangedAt.set(key, row.at);
          }
        }
      } catch (error) {
        logger.error('Pricing Manager: could not read cost changes', { error });
      }
    }

    const enrichedProducts = products.map((p) => {
      const cost = pricingManagerCostParts(p);
      const { flags, listed } = priceForFilters(p);
      const releasedAt = p.pricingReleasedAt ? new Date(p.pricingReleasedAt) : null;
      const changedAt = [
        costChangedAt.get(`${pak(p.lwin18)}|`),
        costChangedAt.get(`${pak(p.lwin18)}|${p.ownerId ?? ''}`),
      ].filter((at): at is Date => at != null);

      return {
        ...p,
        /** On the price list, by the catalogue's own rule (isListedHolding) */
        listed,
        /** A stored PC price now under its In Bond price, at the price list's rates */
        pcBelowInBond: flags.pcBelowInBond,
        /** Import, override, logistics or transfer changed after the release */
        costChangedSinceRelease:
          releasedAt != null && changedAt.some((at) => new Date(at) > releasedAt),
        // importPricePerBottle now carries the PAID goods cost (ex-freight)
        importPricePerBottle: cost.importPricePerBottle,
        /*
          Set from the stock's own supplier invoice, so a typed import price
          would be ignored: the cell is shown read-only, with this reason.
        */
        importLockedReason: cost.importFromInvoice
          ? invoicedImportMessage(p.lotShipmentNumber)
          : null,
        // live group/shipment freight per bottle (read-only; auto-updates)
        systemLogistics: cost.systemLogistics,
        // most recent realized sale (Zoho B2B or PCO), null if never sold
        /*
          This owner's own last sale; the wine's only where nobody else holds
          it, since then there is no doubt whose bottles sold.
        */
        lastSold:
          lastSoldByOwner[`${pak(p.lwin18)}|${p.ownerId ?? ''}`] ??
          ((p.otherHolders ?? []).length === 0
            ? (lastSoldMap[pak(p.lwin18)] ?? null)
            : null),
      };
    });

    // Count total for pagination
    const countSubquery = db
      .select({
        lwin18: wmsStock.lwin18,
      })
      .from(wmsStock)
      .leftJoin(
        wmsProductPricing,
        sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${lwinPakKey(wmsStock.lwin18)}`,
      )
      .leftJoin(ownerPricingJoin(ownerReady), sql`true`)
      .leftJoin(
        wmsOwnerPricingSettings,
        eq(wmsOwnerPricingSettings.ownerId, wmsStock.ownerId),
      )
      .where(and(...whereConditions))
      .groupBy(wmsStock.lwin18, wmsStock.ownerId)
      .having(and(...conditions))
      .as('counted');

    const totalCount = filteredProducts
      ? filteredProducts.length
      : ((
          await db
            .select({ count: sql<number>`COUNT(*)::int` })
            .from(countSubquery)
        )[0]?.count ?? 0);

    /*
      The rows the KPI tiles are summed from: every wine on hand for the
      selected owner and category, with the same pricing inputs and the same
      cost parts as the table rows. The tiles are priced on the page with
      pricePricingManagerRow and the toolbar rates the table uses, so a tile
      is the sum of what the rows show. They used to be priced here in SQL
      with margin tiers and PC on landed cost, a model the rows never used.
    */
    const summaryRows = input.includeSummary
      ? (await getStockValuationRows({ ownerId, category })).map((r) => ({
          lwin18: r.lwin18,
          category: r.category,
          importPricePerBottle: r.importPricePerBottle,
          costOverridePerBottle: r.costOverridePerBottle,
          systemLogistics: r.systemLogistics,
          lineLogistics: r.lineLogistics,
          isCraftCulture: r.isCraftCulture,
          transferPricePerBottle: r.transferPricePerBottle,
          isZeroTransferOwner: r.isZeroTransferOwner,
          ownerInbondPct: r.ownerInbondPct,
          ownerPcPct: r.ownerPcPct,
          b2bMarginPct: r.b2bMarginPct,
          pcMarginPct: r.pcMarginPct,
          sellMarginPct: r.sellMarginPct,
          sellingPricePerBottle: r.sellingPricePerBottle,
          ownerPcPrice: r.ownerPcPrice,
          bottles: r.lots.reduce((sum, lot) => sum + lot.bottles, 0),
          /* Each stock row at its own lot's cost, for Stock at Cost */
          lots: r.lots,
        }))
      : [];

    // In-transit (inbound shipment) products — returned separately so the
    // on-hand pagination is untouched. Cost comes from the shipment.

    type InboundRow = {
      lwin18: string;
      productName: string;
      producer: string | null;
      vintage: number | null;
      caseConfig: number | null;
      bottleSize: string | null;
      totalCases: number;
      category: string | null;
      ownerNames: string[];
      ownerCount: number;
      /** The shipment's partner — who owns this wine while it is in transit. */
      ownerId: string | null;
      ownerLogistics: number | null;
      ownerInbondPct: number | null;
      ownerPcPct: number | null;
      importPricePerBottle: number | null;
      /** 1 for Cru Wine / Crurated, whose transfer defaults to $0 */
      isZeroTransferOwner: number;
      /** 1 for Craft & Culture's own line: the $22.50 wine logistics fallback */
      isCraftCulture: number;
      /** A PC price typed for this owner in the old per-owner table */
      ownerPcPrice: number | null;
      /** Bought for a client or distributor: the price list never offers it */
      earmarked: boolean;
      /** Passes the release gate for this line's owner (inboundPricingGate) */
      gatePasses: boolean;
      /**
       * The wine is released, but on a row another owner also prices from:
       * release is per wine, so this owner's line cannot be released apart
       */
      releaseSharedElsewhere: boolean;
      /** On the in-transit price list, by the list's own rules */
      listed: boolean;
      sellingPricePerBottle: number | null;
      costOverridePerBottle: number | null;
      lineLogistics: number | null;
      transferPricePerBottle: number | null;
      sellMarginPct: number | null;
      b2bMarginPct: number | null;
      pcMarginPct: number | null;
      pricingReleasedAt: Date | null;
      /** Held for its owner — never listed, whatever else is true */
      notForSale: boolean;
      /** No HS code means the wine feed never sees it */
      hsCode: string | null;
      shipmentStatus: string;
      /** The freight allocated to the line; pricing applies the logistics rule */
      systemLogistics: number;
      /** True while no freight is allocated, so the rule's fallback applies. */
      logisticsIsEstimate: boolean;
      earliestEta: Date | null;
      /** Which consignment this line arrived on — two can hold the same wine. */
      shipmentNumber: string | null;
      isInbound: true;
    };
    let inbound: InboundRow[] = [];

    if (includeInbound) {
      // Grouped by SHIPMENT as well as wine and pack. The same wine arriving on
      // two consignments has two different costs, and merging them showed one
      // line at MAX(cost) — so half the bottles were priced off the wrong cost
      // and the cheaper consignment's margin was invisible.
      const groupKey = sql`${logisticsShipmentItems.shipmentId}::text || '|' || COALESCE(${inboundLineOwner()}::text, '') || '|' || COALESCE(${logisticsShipmentItems.lwin}, ${logisticsShipmentItems.productName}) || '-' || COALESCE(${logisticsShipmentItems.bottlesPerCase}::text, '12') || 'x' || COALESCE(${logisticsShipmentItems.bottleSizeMl}::text, '750')`;
      const inboundConditions = [
        eq(logisticsShipments.type, 'inbound'),
        // Filtering by owner used to drop in-transit wine entirely, because it
        // had no owner to match on.
        ...(ownerId ? [sql`${inboundLineOwner()} = ${ownerId}`] : []),
        inArray(logisticsShipments.status, [...INBOUND_SHIPMENT_STATUSES]),
        /*
          In-transit lines are where pricing is actually done, so the
          released filter has to reach them too — filtering the landed list
          alone would leave the toggle looking broken in the one place it
          matters.
        */
        /*
          Matched pack-agnostically, like the badge beside it.

          Written to match the price list's own gate, which asked on the exact
          code — so a wine released under its 2-pack sat in "Not on price list"
          wearing an ON PRICE LIST badge on its 4-pack line. The filter and the
          badge have to answer the same question or the queue lies.
        */
        /*
          Released for THIS line's owner (ownerReleasedAt), as the price list's
          gate asks it. Matched on inboundLineKey, so an unmapped line finds
          its release.
        */
        ...(active.has('notReleased')
          ? [sql`${ownerReleasedAt()} IS NULL`]
          : active.has('released')
            ? [sql`${ownerReleasedAt()} IS NOT NULL`]
            : []),
        /*
          "On / Not on price list", "No import", "Unpriced" and "Below cost"
          are answered over the priced rows below, by the price list's rules.
        */
      ];

      if (search) {
        inboundConditions.push(
          or(
            ilike(logisticsShipmentItems.productName, `%${search}%`),
            ilike(logisticsShipmentItems.producer, `%${search}%`),
            ilike(logisticsShipmentItems.lwin, `%${search}%`),
          )!,
        );
      }
      if (category) {
        const hsCodes =
          category === 'Wine'
            ? ['22042100', '22041000']
            : category === 'Spirits'
              ? [
                  '22084000',
                  '22083000',
                  '22082000',
                  '22089090',
                  '22085000',
                  '22087000',
                  '22086000',
                ]
              : ['22030000', '22060000'];
        inboundConditions.push(inArray(logisticsShipmentItems.hsCode, hsCodes));
      }

      const earmarked = await getEarmarkedShipmentItemIds();

      const inboundRows = await db
        .select({
          lwin18: sql<string>`COALESCE(MAX(${logisticsShipmentItems.lwin}), MAX(${logisticsShipmentItems.productName}))`,
          productName: sql<string>`MAX(${logisticsShipmentItems.productName})`,
          producer: sql<string | null>`MAX(${logisticsShipmentItems.producer})`,
          caseConfig: sql<
            number | null
          >`MAX(${logisticsShipmentItems.bottlesPerCase})::int`,
          bottleSizeMl: sql<
            number | null
          >`MAX(${logisticsShipmentItems.bottleSizeMl})::int`,
          totalCases: sql<number>`${sumAcrossPricingRows(logisticsShipmentItems.cases)}::int`,
          /*
            What the line is priced from, shared with the in-transit price
            list so the two are fed the same figures.
          */
          ...inboundPricingSelect,
          /*
            Released for THIS owner, not for anyone who happens to hold the
            wine. The flag used to live on the pricing row, which is keyed on
            the wine alone, so a client's consignment read as published because
            C&C had released its own stock of the same wine.
          */
          /*
            Everything the price list also insists on.

            "On price list" only ever meant "released", while the catalogue
            applies several more gates — held for its owner, no HS code so it
            falls outside the Wine feed, a shipment whose status has moved past
            in-transit. A wine could carry the badge and be absent from the
            list with nothing to explain the gap.
          */
          pricingReleasedAt: sql<Date | null>`MAX(${ownerReleasedAt()})`,
          gatePasses: sql<boolean>`BOOL_AND(${inboundPricingGate()})`,
          /* Bought for a client or distributor on a purchase: never offered */
          earmarked:
            earmarked.length > 0
              ? sql<boolean>`BOOL_AND(${inArray(logisticsShipmentItems.id, earmarked)})`
              : sql<boolean>`false`,
          releaseSharedElsewhere: sql<boolean>`BOOL_OR(opp.opp_shared_ok IS FALSE AND ${wmsProductPricing.pricingReleasedAt} IS NOT NULL)`,
          notForSale: sql<boolean>`BOOL_OR(COALESCE(${logisticsShipmentItems.notForSale}, ${logisticsShipments.notForSale}))`,
          hsCode: sql<string | null>`MAX(${logisticsShipmentItems.hsCode})`,
          shipmentStatus: sql<string>`MAX(${logisticsShipments.status}::text)`,

          earliestEta: sql<Date | null>`MIN(${logisticsShipments.eta})`,
          shipmentNumber: sql<
            string | null
          >`MAX(${logisticsShipments.shipmentNumber})`,
          // In-transit wine has an owner — the shipment's partner — it was just
          // never joined, so the row showed no owner and quietly took the house
          // rates instead of that partner's.
          ownerId: sql<string | null>`MAX(${inboundLineOwner()}::text)`,
          ownerName: sql<string | null>`MAX(${partners.businessName})`,
        })
        .from(logisticsShipmentItems)
        .innerJoin(
          logisticsShipments,
          eq(logisticsShipmentItems.shipmentId, logisticsShipments.id),
        )
        .leftJoin(partners, sql`${partners.id} = ${inboundLineOwner()}`)
        .leftJoin(
          wmsOwnerPricingSettings,
          sql`${wmsOwnerPricingSettings.ownerId} = ${inboundLineOwner()}`,
        )
        // On the key in-transit edits are written under (see inboundLineKey)
        .leftJoin(
          wmsProductPricing,
          sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${inboundLineKey()}`,
        )
        .leftJoin(ownerPricingJoin(ownerReady, 'inbound'), sql`true`)
        .where(and(...inboundConditions))
        .groupBy(groupKey)
        .orderBy(asc(sql`MAX(${logisticsShipmentItems.productName})`))
        .limit(300);

      inbound = inboundRows.map((r) => ({
        lwin18: r.lwin18,
        productName: r.productName,
        producer: r.producer,
        // Derive vintage from a dashed LWIN (positions 8-11); null if the key
        // is a product-name fallback rather than a real LWIN.
        vintage: /^\d{7}-(\d{4})-/.test(r.lwin18)
          ? Number(r.lwin18.slice(8, 12))
          : null,
        caseConfig: r.caseConfig,
        bottleSize: r.bottleSizeMl != null ? `${r.bottleSizeMl / 10}cl` : null,
        totalCases: r.totalCases,
        category: r.category,
        ownerNames: r.ownerName ? [r.ownerName] : [],
        ownerCount: r.ownerName ? 1 : 0,
        ownerId: r.ownerId,
        ownerLogistics: r.ownerLogistics,
        ownerInbondPct: r.ownerInbondPct,
        ownerPcPct: r.ownerPcPct,
        importPricePerBottle: r.importPricePerBottle,
        isZeroTransferOwner: r.isZeroTransferOwner,
        isCraftCulture: r.isCraftCulture,
        ownerPcPrice: r.ownerPcPrice,
        gatePasses: r.gatePasses === true,
        earmarked: r.earmarked === true,
        releaseSharedElsewhere: r.releaseSharedElsewhere === true,
        sellingPricePerBottle: r.sellingPricePerBottle,
        costOverridePerBottle: r.costOverridePerBottle,
        lineLogistics: r.lineLogistics,
        transferPricePerBottle: r.transferPricePerBottle,
        sellMarginPct: r.sellMarginPct,
        b2bMarginPct: r.b2bMarginPct,
        pcMarginPct: r.pcMarginPct,
        pricingReleasedAt: r.pricingReleasedAt,
        notForSale: r.notForSale,
        hsCode: r.hsCode,
        shipmentStatus: r.shipmentStatus,
        /*
          The freight actually allocated to the line. Until the freight
          invoice is loaded, pricing falls back exactly as for landed stock
          ($22.50 for C&C wine, nothing for others or for spirits); it was a
          flat $20 on everything, so a partner's consignment or a spirit
          listed dearer in transit than the day it landed.
        */
        systemLogistics: inboundPricingInput(r).systemLogistics,
        logisticsIsEstimate:
          r.lineLogistics == null &&
          !(r.allocatedFreight && r.allocatedFreight > 0),
        earliestEta: r.earliestEta,
        shipmentNumber: r.shipmentNumber,
        isInbound: true as const,
      }))
        .map((row) => {
          const priced = pricePricingManagerRow(row, PRICE_LIST_RATES);

          return {
            ...row,
            /* The in-transit price list's own rules, priced as it prices */
            listed:
              row.gatePasses &&
              !row.earmarked &&
              !row.notForSale &&
              row.hsCode != null &&
              (priced.inBond ?? 0) > 0,
            flags: pricingRowFlags(priced),
          };
        })
        .filter((row) => passesPriceFilters(row.flags, row.listed))
        .map(({ flags: _flags, ...row }) => row);
    }

    return {
      inbound,
      products: enrichedProducts,
      pagination: {
        total: totalCount,
        limit,
        offset,
        hasMore: offset + enrichedProducts.length < totalCount,
      },
      /** Priced into the KPI tiles on the page; see summarisePricingManagerRows */
      summaryRows,
    };
  });

export default adminGetPricingProducts;
