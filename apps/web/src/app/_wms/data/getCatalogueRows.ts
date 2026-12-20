import { and, eq, inArray, or, sql } from 'drizzle-orm';

import { SELLABLE_STATUSES } from '@/app/_consignment/utils/mandateStatuses';
import db from '@/database/client';
import {
  products,
  saleMandateLots,
  saleMandates,
  wmsOwnerPricingSettings,
  wmsProductPricing,
  wmsStock,
} from '@/database/schema';

import lotShipmentCost from '../utils/lotShipmentCost';
import lwinPakKey from '../utils/lwinPakKey';
import onPriceListConditions from '../utils/onPriceListConditions';
import ownerPricingJoin from '../utils/ownerPricingJoin';
import ownerPricingReady from '../utils/ownerPricingReady';
import priceListPrice, { mandateFloorCommissionPct } from '../utils/priceListPrice';
import stockPricingInput from '../utils/stockPricingInput';
import stockPricingSelect from '../utils/stockPricingSelect';
import sumAcrossPricingRows from '../utils/sumAcrossPricingRows';

export interface CatalogueRow {
  lwin18: string;
  product: string;
  producer: string | null;
  vintage: number | null;
  region: string | null;
  country: string | null;
  category: string | null;
  owner: string | null;
  caseConfig: number;
  bottleSize: string | null;
  availableCases: number;
  availableBottles: number;
  /** In-Bond B2B (trade) price */
  ibPerBottle: number;
  ibPerCase: number;
  /** Private-Client (retail, home-delivery) price */
  pcPerBottle: number;
  pcPerCase: number;
  /**
   * When the wine first came into the warehouse: the earliest received date
   * (or, where none was recorded, the date the stock row was booked) across
   * the stock rows listed for it. Null for wine still in transit.
   */
  firstReceivedAt: Date | null;
}

export interface CatalogueFilters {
  category?: string; // 'Wine' | 'Spirits' | 'RTD'
  ownerId?: string;
  search?: string;
  /**
   * Keep wines with no price (In Bond at 0). Staff tools only: a client,
   * member or partner feed must never carry an unpriced wine, because a zero
   * reads as a price and a member could reserve it at $0.
   */
  includeUnpriced?: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The larger of two values, ignoring nulls, as SQL MAX() does */
const maxOf = <T extends string | number>(a: T | null, b: T | null) =>
  a == null ? b : b == null ? a : b > a ? b : a;

/**
 * Single source of truth for the consumer catalogue feed.
 *
 * Groups live WMS stock (only availableCases > 0) per wine and owner, exactly
 * as the Pricing Manager does, prices each holder with the Pricing Manager's
 * own function (pricePricingManagerRow via priceListPrice) and lists each wine
 * once — at that holder's Pricing Manager price where one owner holds it, or
 * the bottle-weighted average of the holders' prices where several do.
 * Landed = import + logistics + transfer + override, from the newest lot; In
 * Bond = Landed ÷ (1 − InBond%); PC = In Bond ÷ (1 − PC%).
 *
 * @param filters - Optional category / owner / search narrowing
 * @returns One row per product (lwin18) with live availability + IB & PC prices;
 *   wines with no price are left out unless `includeUnpriced` is set
 */
const getCatalogueRows = async (
  filters: CatalogueFilters = {},
): Promise<CatalogueRow[]> => {
  /*
    Stock held for its owner never reaches a price surface. It sits in the
    warehouse like anything else, so availability alone cannot tell them
    apart — which is why a client's cellar in storage used to appear here
    with an in-bond and a private-client price computed for it.
  */
  /*
    Wine placed with a distributor is theirs to sell, and leaving it here would
    offer the same bottles twice. The rules live in onPriceListConditions so the
    parcels a cellar order is filled from are exactly the rows counted here.
  */
  const where = onPriceListConditions();
  if (filters.category) {
    where.push(
      filters.category === 'Wine'
        ? or(eq(wmsStock.category, 'Wine'), sql`${wmsStock.category} IS NULL`)!
        : eq(wmsStock.category, filters.category),
    );
  }
  if (filters.ownerId) where.push(eq(wmsStock.ownerId, filters.ownerId));
  if (filters.search) {
    const q = `%${filters.search}%`;
    where.push(
      or(
        sql`${wmsStock.productName} ILIKE ${q}`,
        sql`${wmsStock.producer} ILIKE ${q}`,
      )!,
    );
  }

  /*
    The highest price a member has asked for each parcel, across every mandate
    still live on it. The catalogue prices from the cost model — landed cost and
    our margins — which knows nothing about what a member agreed to receive, so
    accepting a mandate would have listed their wine at our number rather than
    theirs.

    Joined through the offer's own parcels. It was joined by wine, any pack, so
    Ihab's 6-bottle Lienhardt offer at $91.36 floored his 3-bottle lot of the
    same wine at $96.17, against its own $75.41 (Sophie, 9 Dec 2026).
  */
  /*
    And the floor each offer sets: its ask ÷ (1 − its commission), at the rate
    agreed on the mandate where there is one, else the higher house rate. The
    same arithmetic as mandateFloorPerBottle; the ask alone, grossed up at the
    house rate, under-floored a mandate agreed at a higher commission.
  */
  const houseFloorPct = mandateFloorCommissionPct(null);
  const liveMandates = db
    .select({
      stockId: saleMandateLots.stockId,
      ask: sql<number>`MAX(${saleMandates.askPerBottleUsd})`.as('ask'),
      floor: sql<number>`MAX(${saleMandates.askPerBottleUsd} / (1 - LEAST(GREATEST(COALESCE(${saleMandates.commissionPctOverride}, ${houseFloorPct}), 0), 99) / 100.0))`.as('ask_floor'),
    })
    .from(saleMandateLots)
    .innerJoin(saleMandates, eq(saleMandates.id, saleMandateLots.mandateId))
    .where(inArray(saleMandates.status, [...SELLABLE_STATUSES]))
    .groupBy(saleMandateLots.stockId)
    .as('live_mandates');

  /*
    One group per wine PER OWNER, exactly as the Pricing Manager groups its
    rows, selecting exactly what it selects (stockPricingSelect).

    This grouped by wine alone and took the highest of every input across all
    lots and owners, so a wine never carried the Pricing Manager's price unless
    it had one lot and one owner. Alain's Fourrier Chambolle, bought at $170
    and $282, listed off the dearer lot and the largest freight of any lot while
    the Pricing Manager priced the newest; a wine two owners held listed one
    owner's import with the other's override and margin; and the C&C logistics
    fallback and the Crurated $0 transfer were tested against whichever owner
    name sorted last.
  */
  const ownerRows = await db
    .select({
      lwin18: wmsStock.lwin18,
      ownerId: wmsStock.ownerId,
      ...stockPricingSelect,
      mandateAsk: sql<number | null>`MAX(${liveMandates.ask})`,
      mandateFloor: sql<number | null>`MAX(${liveMandates.floor})`,
      /*
        Text describing the whole line is taken across every owner in SQL, so
        it compares by the database's collation exactly as the one-row-per-wine
        query did (a JavaScript comparison would order 'Craft & Culture' and
        'CRURATED' the other way round).
      */
      product: sql<string>`MAX(MAX(${wmsStock.productName})) OVER (PARTITION BY ${wmsStock.lwin18})`,
      producer: sql<
        string | null
      >`MAX(MAX(${wmsStock.producer})) OVER (PARTITION BY ${wmsStock.lwin18})`,
      lineCategory: sql<
        string | null
      >`MAX(MAX(${wmsStock.category})) OVER (PARTITION BY ${wmsStock.lwin18})`,
      vintage: sql<number | null>`MAX(${wmsStock.vintage})`,
      owner: sql<
        string | null
      >`MAX(MAX(${wmsStock.ownerName})) OVER (PARTITION BY ${wmsStock.lwin18})`,
      caseConfig: sql<number>`MAX(${wmsStock.caseConfig})`,
      bottleSize: sql<
        string | null
      >`MAX(MAX(${wmsStock.bottleSize})) OVER (PARTITION BY ${wmsStock.lwin18})`,
      availableCases: sql<number>`${sumAcrossPricingRows(wmsStock.availableCases)}::int`,
      /*
        Decoded as the column is: a bare MIN() comes back from the driver as
        text. MIN is unaffected by the pricing joins repeating a stock row.
      */
      firstReceivedAt: sql<Date | null>`MIN(COALESCE(${wmsStock.receivedAt}, ${wmsStock.createdAt}))`.mapWith(
        wmsStock.receivedAt,
      ),
    })
    .from(wmsStock)
    .leftJoin(
      wmsProductPricing,
      sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${lwinPakKey(wmsStock.lwin18)}`,
    )
    .leftJoin(ownerPricingJoin(await ownerPricingReady()), sql`true`)
    .leftJoin(lotShipmentCost, sql`true`)
    .leftJoin(
      wmsOwnerPricingSettings,
      eq(wmsOwnerPricingSettings.ownerId, wmsStock.ownerId),
    )
    .leftJoin(liveMandates, eq(liveMandates.stockId, wmsStock.id))
    .where(and(...where))
    .groupBy(wmsStock.lwin18, wmsStock.ownerId);

  /*
    A member's offer lists only the bottles they offered. Accepting it opens the
    whole stock row (notForSale is per row), so the list showed the full case:
    Ihab offered 2 of a 3 x 75cl and the trade list read 1 case (Sophie, 9 Dec
    2026). A row that has been listed through an offer counts only the bottles
    still on its live lots, which is also all allocateParcels will sell. Rows
    never offered are counted as before.
  */
  const offerLots = db
    .select({
      stockId: saleMandateLots.stockId,
      bottles: sql<number>`SUM(CASE WHEN ${inArray(saleMandates.status, [...SELLABLE_STATUSES])}
        THEN ${saleMandateLots.bottlesRemaining} ELSE 0 END)`.as('offer_bottles'),
    })
    .from(saleMandateLots)
    .innerJoin(saleMandates, eq(saleMandates.id, saleMandateLots.mandateId))
    .where(inArray(saleMandates.status, [...SELLABLE_STATUSES, 'sold']))
    .groupBy(saleMandateLots.stockId)
    .as('offer_lots');

  const offered = await db
    .select({
      lwin18: wmsStock.lwin18,
      ownerId: wmsStock.ownerId,
      rowBottles: sql<number>`SUM(${wmsStock.availableCases} * GREATEST(COALESCE(${wmsStock.caseConfig}, 1), 1))::int`,
      offerBottles: sql<number>`SUM(LEAST(${wmsStock.availableCases} * GREATEST(COALESCE(${wmsStock.caseConfig}, 1), 1), ${offerLots.bottles}))::int`,
    })
    .from(wmsStock)
    .innerJoin(offerLots, eq(offerLots.stockId, wmsStock.id))
    .where(and(...where))
    .groupBy(wmsStock.lwin18, wmsStock.ownerId);

  /* Bottles the offers hold back from each wine and owner's shelf count */
  const heldBack = new Map(
    offered.map((row) => [
      `${row.lwin18}|${row.ownerId}`,
      Math.max(0, Number(row.rowBottles) - Number(row.offerBottles)),
    ]),
  );
  const bottlesOf = (row: (typeof ownerRows)[number]) =>
    Number(row.availableCases) * Math.max(row.caseConfig || 1, 1) -
    (heldBack.get(`${row.lwin18}|${row.ownerId}`) ?? 0);

  /* Then one line per wine: quantities summed, every holder priced */
  type OwnerRow = (typeof ownerRows)[number];
  const byLwin = new Map<
    string,
    OwnerRow & {
      holders: ReturnType<typeof stockPricingInput<OwnerRow>>[];
      /** Bottles each holder lists, in the order of `holders` */
      holderBottles: number[];
      bottles: number;
    }
  >();

  for (const row of ownerRows) {
    const line = byLwin.get(row.lwin18);

    if (!line) {
      byLwin.set(row.lwin18, {
        ...row,
        availableCases: Number(row.availableCases),
        holders: [stockPricingInput(row)],
        holderBottles: [bottlesOf(row)],
        bottles: bottlesOf(row),
      });
      continue;
    }

    line.holders.push(stockPricingInput(row));
    line.holderBottles.push(bottlesOf(row));
    line.availableCases += Number(row.availableCases);
    line.bottles += bottlesOf(row);
    line.mandateAsk = maxOf(line.mandateAsk, row.mandateAsk);
    line.mandateFloor = maxOf(line.mandateFloor, row.mandateFloor);
    line.vintage = maxOf(line.vintage, row.vintage);
    line.caseConfig = maxOf(line.caseConfig, row.caseConfig) ?? line.caseConfig;
    line.firstReceivedAt =
      line.firstReceivedAt == null
        ? row.firstReceivedAt
        : row.firstReceivedAt == null || line.firstReceivedAt <= row.firstReceivedAt
          ? line.firstReceivedAt
          : row.firstReceivedAt;
  }

  const rows = [...byLwin.values()];

  const lwins = rows.map((r) => r.lwin18);
  if (lwins.length === 0) return [];

  // Region/country from the product master (wms_stock doesn't carry region).
  // Matched on LWIN7 (the first 7 digits — the wine itself), NOT the full
  // LWIN18: the pack digits differ between a stock line and its product-master
  // row, so an exact match returns nothing. Region and country are properties
  // of the wine, so they hold across every vintage, pack and bottle size.
  const lwin7Of = (lwin18: string) => lwin18.slice(0, 7);
  const lwin7s = [...new Set(lwins.map(lwin7Of))];
  const regionRows = await db
    .select({
      lwin7: sql<string>`LEFT(${products.lwin18}, 7)`,
      region: products.region,
      country: products.country,
    })
    .from(products)
    .where(inArray(sql`LEFT(${products.lwin18}, 7)`, lwin7s));
  const regionMap = new Map<
    string,
    { region: string | null; country: string | null }
  >();
  regionRows.forEach((r) => {
    const prev = regionMap.get(r.lwin7);
    // Prefer the first row that actually carries a region/country.
    if (!prev || (!prev.region && r.region) || (!prev.country && r.country)) {
      regionMap.set(r.lwin7, {
        region: r.region ?? prev?.region ?? null,
        country: r.country ?? prev?.country ?? null,
      });
    }
  });

  const priced = rows.map((r) => {
    /*
      One row per wine at the average of its holders' prices, weighted by the
      bottles each lists, never under any holder's landed cost or the highest
      live ask (Sophie, 9 Dec 2026). It took the highest holder's price, so
      Alain's Clos des Goisses listed at Ihab's.
    */
    const { ibPerBottle, pcPerBottle } = priceListPrice(
      r.holders,
      r.mandateAsk,
      r.holderBottles,
      r.mandateFloor,
    );

    const cc = r.caseConfig || 1;
    const region = regionMap.get(lwin7Of(r.lwin18));
    return {
      lwin18: r.lwin18,
      product: r.product,
      producer: r.producer,
      vintage: r.vintage,
      region: region?.region ?? null,
      country: region?.country ?? null,
      category: r.lineCategory,
      owner: r.owner,
      caseConfig: cc,
      bottleSize: r.bottleSize,
      /* Whole cases only; an offer of part of a case shows in bottles */
      availableCases: heldBack.size ? Math.floor(r.bottles / cc) : r.availableCases,
      availableBottles: heldBack.size ? r.bottles : r.availableCases * cc,
      ibPerBottle: round2(ibPerBottle),
      ibPerCase: round2(ibPerBottle * cc),
      pcPerBottle: round2(pcPerBottle),
      pcPerCase: round2(pcPerBottle * cc),
      firstReceivedAt: r.firstReceivedAt ?? null,
    };
  });

  /*
    A wine with no cost (no invoice line, no typed import, no override) prices
    at 0. It listed at $0 on the trade list, the partner API and the Cellar
    List, where a member could reserve it at $0 (audit 15 Dec 2026). It stays
    off every feed until it has a price.
  */
  return filters.includeUnpriced
    ? priced
    : priced.filter((row) => row.ibPerBottle > 0);
};

export default getCatalogueRows;
