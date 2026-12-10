import { and, asc, desc, eq, ilike, inArray, like, or, sql } from 'drizzle-orm';

import findPartnerByClientCode from '@/app/_cellar/data/findPartnerByClientCode';
import getClientCodes from '@/app/_cellar/data/getClientCodes';
import db from '@/database/client';
import {
  lwinWines,
  wmsLocations,
  wmsStock,
} from '@/database/schema';
import { wmsOperatorProcedure } from '@/lib/trpc/procedures';

import { getStockByProductSchema } from '../schemas/stockQuerySchema';
import lwinPackAgnosticPattern from '../utils/lwinPackAgnosticPattern';
import normalizeLwin18 from '../utils/normalizeLwin18';

/**
 * Get stock grouped by product (LWIN) with location breakdown
 * Shows all products in warehouse with quantities across all locations
 *
 * @example
 *   await trpcClient.wms.admin.stock.getByProduct.query({
 *     search: "margaux",
 *     ownerId: "uuid",
 *     limit: 50,
 *     offset: 0
 *   });
 */
const adminGetStockByProduct = wmsOperatorProcedure
  .input(getStockByProductSchema)
  .query(async ({ input }) => {
    const {
      search,
      ownerId,
      category,
      hasExpiry,
      quickFilter,
      includeZeroQty,
      vintageFrom,
      vintageTo,
      sortBy,
      sortOrder,
      limit,
      offset,
    } = input;

    // Exclude zero-quantity stock records unless explicitly requested
    // A cracked case leaves loose bottles with quantityCases 0 — filtering on
    // cases alone made those wines vanish from the explorer entirely, which
    // reads as "we don't have it" when five bottles are sitting in the bay.
    const conditions = [];
    if (!includeZeroQty) {
      conditions.push(
        sql`(${wmsStock.quantityCases} > 0 OR ${wmsStock.openBottles} > 0)`,
      );
    }

    if (search) {
      // Searching by a code has to survive the two ways a code differs from the
      // stock row that holds the wine:
      //   - shape: a Zoho SKU is often compact (110469520150100750) while stock
      //     is dashed (1104695-2015-01-00750)
      //   - pack: a single-bottle order line is `…-01-…` but the wine sits on
      //     the shelf as a 6-pack, `…-06-…`
      // Without this, pasting a SKU that IS in the warehouse returns nothing.
      const trimmed = search.trim();
      const normalized = normalizeLwin18(trimmed);
      const packPattern = lwinPackAgnosticPattern(normalized);

      // A member's reference (PC-1001), as printed on their cases
      const codeOwnerId = await findPartnerByClientCode(trimmed);

      const searchMatch = or(
        ...(codeOwnerId ? [eq(wmsStock.ownerId, codeOwnerId)] : []),
        ilike(wmsStock.productName, `%${search}%`),
        ilike(wmsStock.producer, `%${search}%`),
        ilike(wmsStock.lwin18, `%${search}%`),
        ...(normalized !== trimmed
          ? [ilike(wmsStock.lwin18, `%${normalized}%`)]
          : []),
        ...(packPattern ? [like(wmsStock.lwin18, packPattern)] : []),
      );
      if (searchMatch) conditions.push(searchMatch);
    }

    if (ownerId) {
      conditions.push(eq(wmsStock.ownerId, ownerId));
    }

    if (category) {
      // Include NULL category in Wine filter (legacy imports without category)
      if (category === 'Wine') {
        conditions.push(
          or(
            eq(wmsStock.category, 'Wine'),
            sql`${wmsStock.category} IS NULL`,
          ),
        );
      } else {
        conditions.push(eq(wmsStock.category, category));
      }
    }

    if (hasExpiry) {
      conditions.push(sql`${wmsStock.expiryDate} IS NOT NULL`);
    }

    if (vintageFrom) {
      conditions.push(sql`${wmsStock.vintage} >= ${vintageFrom}`);
    }

    if (vintageTo) {
      conditions.push(sql`${wmsStock.vintage} <= ${vintageTo}`);
    }

    // Quick filter presets
    if (quickFilter === 'reserved') {
      conditions.push(sql`${wmsStock.reservedCases} > 0`);
    } else if (quickFilter === 'expiring') {
      const ninetyDays = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString();
      conditions.push(sql`${wmsStock.expiryDate} IS NOT NULL AND ${wmsStock.expiryDate} <= ${ninetyDays}`);
    } else if (quickFilter === 'ownStock') {
      conditions.push(eq(wmsStock.ownerName, 'Craft & Culture'));
    } else if (quickFilter === 'consignment') {
      conditions.push(sql`${wmsStock.ownerName} != 'Craft & Culture'`);
    }

    // HAVING conditions for aggregate-level filters
    const havingConditions = [];
    if (quickFilter === 'lowStock') {
      havingConditions.push(sql`SUM(${wmsStock.availableCases}) <= 2`);
    }

    // Group by LWIN18 + caseConfig so different pack sizes (6x75cl vs 12x75cl)
    // show as separate rows even if they share the same underlying wine
    const baseQuery = db
      .select({
        lwin18: wmsStock.lwin18,
        productName: sql<string>`MAX(${wmsStock.productName})`,
        /*
          The wine's own record fills a blank producer.

          A repack copies the source row's details, so a split case inherits
          whatever the original carried — and where the original carried
          nothing, so does the single. The LWIN reference knows the producer
          regardless, and a bottle with no producer is invisible to anyone
          browsing by one.
        */
        producer: sql<string | null>`COALESCE(
          NULLIF(TRIM(MAX(${wmsStock.producer})), ''),
          NULLIF(TRIM(MAX(
            COALESCE(${lwinWines.producerTitle}, '') || ' ' || COALESCE(${lwinWines.producerName}, '')
          )), '')
        )`,
        vintage: sql<string | null>`MAX(${wmsStock.vintage})`,
        bottleSize: sql<string | null>`MAX(${wmsStock.bottleSize})`,
        caseConfig: wmsStock.caseConfig,
        totalCases: sql<number>`SUM(${wmsStock.quantityCases})::int`,
        availableCases: sql<number>`SUM(${wmsStock.availableCases})::int`,
        reservedCases: sql<number>`SUM(${wmsStock.reservedCases})::int`,
        locationCount: sql<number>`COUNT(DISTINCT ${wmsStock.locationId})::int`,
        ownerCount: sql<number>`COUNT(DISTINCT ${wmsStock.ownerId})::int`,
        category: sql<string | null>`MAX(${wmsStock.category})`,
        earliestExpiry: sql<Date | null>`MIN(${wmsStock.expiryDate})`,
        hasPerishable: sql<boolean>`BOOL_OR(${wmsStock.isPerishable})`,
      })
      .from(wmsStock)
      // The wine's record, for details a repacked row did not inherit
      .leftJoin(
        lwinWines,
        sql`${lwinWines.lwin} = SUBSTRING(${wmsStock.lwin18} FROM 1 FOR 7)`,
      )
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .groupBy(wmsStock.lwin18, wmsStock.caseConfig);

    // Apply HAVING clause if needed
    const queryWithHaving =
      havingConditions.length > 0
        ? baseQuery.having(and(...havingConditions))
        : baseQuery;

    const products = await queryWithHaving
      .orderBy(
        sortOrder === 'desc'
          ? desc(
              sortBy === 'totalCases'
                ? sql`SUM(${wmsStock.quantityCases} * COALESCE(${wmsStock.caseConfig}, 1))`
                : sortBy === 'productName'
                  ? sql`MAX(${wmsStock.productName})`
                  : sortBy === 'vintage'
                    ? sql`MAX(${wmsStock.vintage})`
                    : sql`MAX(${wmsStock.receivedAt})`,
            )
          : asc(
              sortBy === 'totalCases'
                ? sql`SUM(${wmsStock.quantityCases} * COALESCE(${wmsStock.caseConfig}, 1))`
                : sortBy === 'productName'
                  ? sql`MAX(${wmsStock.productName})`
                  : sortBy === 'vintage'
                    ? sql`MAX(${wmsStock.vintage})`
                    : sql`MAX(${wmsStock.receivedAt})`,
            ),
      )
      .limit(limit)
      .offset(offset);

    // Get total count for pagination (use subquery when HAVING is active)
    let totalCount: number;
    if (havingConditions.length > 0) {
      const countQuery = db
        .select({ lwin18: wmsStock.lwin18, caseConfig: wmsStock.caseConfig })
        .from(wmsStock)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .groupBy(wmsStock.lwin18, wmsStock.caseConfig)
        .having(and(...havingConditions));
      const subResults = await countQuery;
      totalCount = subResults.length;
    } else {
      const [countResult] = await db
        .select({
          count:
            sql<number>`COUNT(DISTINCT (${wmsStock.lwin18} || '-' || COALESCE(${wmsStock.caseConfig}::text, '0')))::int`,
        })
        .from(wmsStock)
        .where(conditions.length > 0 ? and(...conditions) : undefined);
      totalCount = countResult?.count ?? 0;
    }

    // Member references, shown beside the owner so staff learn to match them
    const clientCodes = await getClientCodes();

    // Bays for the whole page in one query, grouped per row in memory below.
    // Uses the same case-or-bottle filter as the list: a bay holding only the
    // loose bottles of a cracked case is still stock, and dropping it left
    // the row with no bays and its bottles missing from the total.
    const pageLwins = [...new Set(products.map((product) => product.lwin18))];
    const pageLocations =
      pageLwins.length > 0
        ? await db
            .select({
              stockId: wmsStock.id,
              locationId: wmsStock.locationId,
              locationCode: wmsLocations.locationCode,
              locationType: wmsLocations.locationType,
              storageMethod: wmsLocations.storageMethod,
              quantityCases: wmsStock.quantityCases,
              availableCases: wmsStock.availableCases,
              openBottles: wmsStock.openBottles,
              ownerId: wmsStock.ownerId,
              ownerName: wmsStock.ownerName,
              notForSale: wmsStock.notForSale,
              lotNumber: wmsStock.lotNumber,
              expiryDate: wmsStock.expiryDate,
              reExportBoeNumber: wmsStock.reExportBoeNumber,
              photos: wmsStock.photos,
              lwin18: wmsStock.lwin18,
              caseConfig: wmsStock.caseConfig,
            })
            .from(wmsStock)
            .innerJoin(wmsLocations, eq(wmsLocations.id, wmsStock.locationId))
            /*
              The same filters as the row's totals, so the bays add up to the
              row. Two wines can share a LWIN: searching "cave" showed Dom
              Pérignon Legacy Edition 2008 as 2 cases, but its breakdown also
              listed the 13 cases of plain Dom Pérignon 2008 on that LWIN
              (4 Dec 2026).
            */
            .where(and(inArray(wmsStock.lwin18, pageLwins), ...conditions))
            .orderBy(asc(wmsLocations.locationCode))
        : [];

    const productsWithLocations = products.map((product) => {
      // A row with no pack size takes every pack of its wine, as before
      const locations = pageLocations
        .filter(
          (location) =>
            location.lwin18 === product.lwin18 &&
            (product.caseConfig === null ||
              location.caseConfig === product.caseConfig),
        )
        .map(
          ({ lwin18: _lwin18, caseConfig: _caseConfig, ...location }) =>
            location,
        );

      // Calculate expiry status
      const now = new Date();
      const ninetyDays = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);
      let expiryStatus: 'none' | 'ok' | 'warning' | 'expired' = 'none';

      if (product.earliestExpiry) {
        if (product.earliestExpiry < now) {
          expiryStatus = 'expired';
        } else if (product.earliestExpiry <= ninetyDays) {
          expiryStatus = 'warning';
        } else {
          expiryStatus = 'ok';
        }
      } else if (!product.hasPerishable) {
        expiryStatus = 'ok';
      }

      const totalOpenBottles = locations.reduce(
        (sum, location) => sum + (location.openBottles ?? 0),
        0,
      );

      return {
        ...product,
        locations: locations.map((location) => ({
          ...location,
          ownerCode: clientCodes.get(location.ownerId) ?? null,
        })),
        expiryStatus,
        // Cases in bottles PLUS the loose bottles left by cracked cases —
        // counting only cases reported 0 bottles for a bay holding five.
        totalBottles:
          product.totalCases * (product.caseConfig ?? 1) + totalOpenBottles,
        totalOpenBottles,
      };
    });

    return {
      products: productsWithLocations,
      pagination: {
        total: totalCount,
        limit,
        offset,
        hasMore: offset + products.length < totalCount,
      },
    };
  });

export default adminGetStockByProduct;
