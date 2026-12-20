import { and, eq, gt, inArray, sql } from 'drizzle-orm';

import db from '@/database/client';
import {
  logisticsShipmentItems,
  logisticsShipments,
  wmsLocations,
  wmsStock,
  wmsStockMovements,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import PRICE_LIST_RATES from '../constants/priceListRates';
import getStockValuationRows from '../data/getStockValuationRows';
import { getStockOverviewSchema } from '../schemas/stockQuerySchema';
import { valuePricingRow } from '../utils/summarisePricingManagerRows';

/**
 * Get comprehensive WMS dashboard overview with KPIs and alerts
 *
 * @example
 *   await trpcClient.wms.admin.stock.getOverview.query({});
 */
const adminGetStockOverview = wmsOperatorProcedure
  .input(getStockOverviewSchema)
  .query(async ({ input }) => {
    const { ownerId } = input;
    // When an owner is selected, scope stock stats + valuation to that owner
    const ownerCond = ownerId ? eq(wmsStock.ownerId, ownerId) : undefined;

    // Prepare date constants for queries (as ISO strings for SQL compatibility)
    const now = new Date();
    const thirtyDaysFromNow = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000).toISOString();
    const ninetyDaysFromNow = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000).toISOString();
    const twentyFourHoursAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

    // Run all queries in parallel for faster response
    const [
      stockStatsResult,
      locationStatsResult,
      occupiedStatsResult,
      expiryStatsResult,
      movementStatsResult,
      stockByOwner,
      receivingStockResult,
      inboundStockResult,
      valuationRows,
    ] = await Promise.all([
      // Get total stock stats
      db
        .select({
          totalCases: sql<number>`COALESCE(SUM(${wmsStock.quantityCases}), 0)::int`,
          /* A single-bottle row's "cases" are bottles, so they are counted apart */
          fullCases: sql<number>`COALESCE(SUM(${wmsStock.quantityCases}) FILTER (WHERE ${wmsStock.caseConfig} IS DISTINCT FROM 1), 0)::int`,
          singleBottles: sql<number>`COALESCE(SUM(${wmsStock.quantityCases}) FILTER (WHERE ${wmsStock.caseConfig} = 1), 0)::int`,
          totalBottles: sql<number>`COALESCE(SUM(${wmsStock.quantityCases} * ${wmsStock.caseConfig} + COALESCE(${wmsStock.openBottles}, 0)), 0)::int`,
          totalAvailable: sql<number>`COALESCE(SUM(${wmsStock.availableCases}), 0)::int`,
          totalReserved: sql<number>`COALESCE(SUM(${wmsStock.reservedCases}), 0)::int`,
          uniqueProducts: sql<number>`COUNT(DISTINCT ${wmsStock.lwin18})::int`,
          uniqueOwners: sql<number>`COUNT(DISTINCT ${wmsStock.ownerId})::int`,
        })
        .from(wmsStock)
        .where(and(gt(wmsStock.quantityCases, 0), ownerCond)),

      // Get location stats
      db
        .select({
          totalLocations: sql<number>`COUNT(*)::int`,
          activeLocations: sql<number>`SUM(CASE WHEN ${wmsLocations.isActive} = true THEN 1 ELSE 0 END)::int`,
        })
        .from(wmsLocations),

      // Get occupied locations count
      db
        .select({
          occupiedLocations: sql<number>`COUNT(DISTINCT ${wmsStock.locationId})::int`,
        })
        .from(wmsStock)
        .where(gt(wmsStock.quantityCases, 0)),

      // Get expiry alerts
      db
        .select({
          expiredCases: sql<number>`COALESCE(SUM(CASE WHEN ${wmsStock.expiryDate} < NOW() THEN ${wmsStock.quantityCases} ELSE 0 END), 0)::int`,
          expiringThirtyDays: sql<number>`COALESCE(SUM(CASE WHEN ${wmsStock.expiryDate} >= NOW() AND ${wmsStock.expiryDate} <= ${thirtyDaysFromNow} THEN ${wmsStock.quantityCases} ELSE 0 END), 0)::int`,
          expiringNinetyDays: sql<number>`COALESCE(SUM(CASE WHEN ${wmsStock.expiryDate} > ${thirtyDaysFromNow} AND ${wmsStock.expiryDate} <= ${ninetyDaysFromNow} THEN ${wmsStock.quantityCases} ELSE 0 END), 0)::int`,
        })
        .from(wmsStock)
        .where(eq(wmsStock.isPerishable, true)),

      // Get recent movement counts
      db
        .select({
          last24Hours: sql<number>`SUM(CASE WHEN ${wmsStockMovements.performedAt} >= ${twentyFourHoursAgo} THEN 1 ELSE 0 END)::int`,
          last7Days: sql<number>`SUM(CASE WHEN ${wmsStockMovements.performedAt} >= ${sevenDaysAgo} THEN 1 ELSE 0 END)::int`,
        })
        .from(wmsStockMovements),

      // Get stock by owner summary
      db
        .select({
          ownerId: wmsStock.ownerId,
          ownerName: wmsStock.ownerName,
          totalCases: sql<number>`SUM(${wmsStock.quantityCases})::int`,
          productCount: sql<number>`COUNT(DISTINCT ${wmsStock.lwin18})::int`,
        })
        .from(wmsStock)
        .where(gt(wmsStock.quantityCases, 0))
        .groupBy(wmsStock.ownerId, wmsStock.ownerName)
        .orderBy(sql`SUM(${wmsStock.quantityCases}) DESC`)
        .limit(10),

      // Get stock in receiving location
      db
        .select({
          casesInReceiving: sql<number>`COALESCE(SUM(${wmsStock.quantityCases}), 0)::int`,
        })
        .from(wmsStock)
        .innerJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
        .where(eq(wmsLocations.locationType, 'receiving')),

      // Get inbound stock from active logistics shipments
      db
        .select({
          inboundCases: sql<number>`COALESCE(SUM(${logisticsShipmentItems.cases}), 0)::int`,
          inboundShipments: sql<number>`COUNT(DISTINCT ${logisticsShipments.id})::int`,
          inboundValue: sql<number>`COALESCE(SUM(${logisticsShipmentItems.cases} * COALESCE(${logisticsShipmentItems.bottlesPerCase}, 12) * COALESCE(${logisticsShipmentItems.landedCostPerBottle}, ${logisticsShipmentItems.productCostPerBottle}, 0)), 0)::float`,
        })
        .from(logisticsShipmentItems)
        .innerJoin(
          logisticsShipments,
          eq(logisticsShipmentItems.shipmentId, logisticsShipments.id),
        )
        .where(
          and(
            eq(logisticsShipments.type, 'inbound'),
            inArray(logisticsShipments.status, [
              'booked',
              'picked_up',
              'in_transit',
              'arrived_port',
              'customs_clearance',
              'cleared',
              'at_warehouse',
            ]),
            // Owner = item override, else the shipment's partner
            ownerId
              ? sql`COALESCE(${logisticsShipmentItems.overrideOwnerId}, ${logisticsShipments.partnerId}) = ${ownerId}`
              : undefined,
          ),
        ),

      /*
        Valued as the Pricing Manager values it: each wine and owner priced by
        pricePricingManagerRow at the price list's rates, each lot at its own
        cost (getStockValuationRows). This had a model of its own that added
        the owner's $25 logistics on top of a landed cost already carrying the
        freight, and took a 0% In Bond margin where the price list takes 10%.
      */
      getStockValuationRows({ ownerId }),
    ]);

    const stockStats = stockStatsResult[0];
    const locationStats = locationStatsResult[0];
    const occupiedStats = occupiedStatsResult[0];
    const expiryStats = expiryStatsResult[0];
    const movementStats = movementStatsResult[0];
    const receivingStock = receivingStockResult[0];
    const inboundStock = inboundStockResult[0];
    /* Each wine and owner valued once, then added up three ways */
    type Value = { costValue: number; inBondValue: number; pcValue: number; cases: number };
    const empty = (): Value => ({ costValue: 0, inBondValue: 0, pcValue: 0, cases: 0 });
    const add = (into: Value, value: ReturnType<typeof valuePricingRow>, cases: number) => {
      into.costValue += value.cost ?? 0;
      // Priced tiers count only wine with a cost, as before
      if (value.cost != null) into.inBondValue += value.inBondValue ?? 0;
      into.pcValue += value.pcValue ?? 0;
      into.cases += cases;
    };
    const valuation = empty();
    const pricedWines = new Set<string>();
    const byOwner = new Map<string, Value & { ownerId: string | null; ownerName: string | null }>();
    const byCategory = new Map<string, Value & { wines: Set<string> }>();

    for (const row of valuationRows) {
      const value = valuePricingRow(
        { ...row, bottles: row.lots.reduce((sum, lot) => sum + lot.bottles, 0) },
        PRICE_LIST_RATES,
      );

      add(valuation, value, row.cases);
      if (value.priced.landed != null) pricedWines.add(row.lwin18);

      const ownerKey = row.ownerId ?? '';
      const owner = byOwner.get(ownerKey) ?? { ...empty(), ownerId: row.ownerId, ownerName: row.ownerName };
      add(owner, value, row.cases);
      byOwner.set(ownerKey, owner);

      const categoryKey = row.category ?? 'Wine';
      const category = byCategory.get(categoryKey) ?? { ...empty(), wines: new Set<string>() };
      add(category, value, row.cases);
      category.wines.add(row.lwin18);
      byCategory.set(categoryKey, category);
    }

    const round = (v: number) => Math.round(v * 100) / 100;

    const totalLocs = locationStats?.totalLocations ?? 0;
    const activeLocs = locationStats?.activeLocations ?? 0;

    return {
      summary: {
        totalCases: stockStats?.totalCases ?? 0,
        fullCases: stockStats?.fullCases ?? 0,
        singleBottles: stockStats?.singleBottles ?? 0,
        totalBottles: stockStats?.totalBottles ?? 0,
        availableCases: stockStats?.totalAvailable ?? 0,
        reservedCases: stockStats?.totalReserved ?? 0,
        uniqueProducts: stockStats?.uniqueProducts ?? 0,
        uniqueOwners: stockStats?.uniqueOwners ?? 0,
      },
      locations: {
        total: totalLocs,
        active: activeLocs,
        occupied: occupiedStats?.occupiedLocations ?? 0,
        utilizationPercent:
          activeLocs > 0
            ? Math.round(((occupiedStats?.occupiedLocations ?? 0) / activeLocs) * 100)
            : 0,
      },
      expiry: {
        expiredCases: expiryStats?.expiredCases ?? 0,
        expiringThirtyDays: expiryStats?.expiringThirtyDays ?? 0,
        expiringNinetyDays: expiryStats?.expiringNinetyDays ?? 0,
        hasAlerts:
          (expiryStats?.expiredCases ?? 0) > 0 || (expiryStats?.expiringThirtyDays ?? 0) > 0,
      },
      movements: {
        last24Hours: movementStats?.last24Hours ?? 0,
        last7Days: movementStats?.last7Days ?? 0,
      },
      pendingPutaway: {
        casesInReceiving: receivingStock?.casesInReceiving ?? 0,
      },
      topOwners: stockByOwner,
      inbound: {
        cases: inboundStock?.inboundCases ?? 0,
        shipments: inboundStock?.inboundShipments ?? 0,
        value: Math.round((inboundStock?.inboundValue ?? 0) * 100) / 100,
      },
      valuation: {
        // Cost (landed) value — kept as `totalValue` for the headline
        totalValue: round(valuation.costValue),
        costValue: round(valuation.costValue),
        inBondValue: round(valuation.inBondValue),
        pcValue: round(valuation.pcValue),
        pricedProducts: pricedWines.size,
        totalProducts: stockStats?.uniqueProducts ?? 0,
        byOwner: [...byOwner.values()]
          .sort((a, b) => b.costValue - a.costValue)
          .slice(0, 15)
          .map((o) => ({
            ownerId: o.ownerId,
            ownerName: o.ownerName,
            costValue: round(o.costValue),
            inBondValue: round(o.inBondValue),
            pcValue: round(o.pcValue),
            cases: o.cases,
          })),
        byCategory: [...byCategory.entries()]
          .sort(([, a], [, b]) => b.costValue - a.costValue)
          .map(([category, c]) => ({
            category,
            costValue: round(c.costValue),
            inBondValue: round(c.inBondValue),
            pcValue: round(c.pcValue),
            cases: c.cases,
            products: c.wines.size,
          })),
      },
    };
  });

export default adminGetStockOverview;
