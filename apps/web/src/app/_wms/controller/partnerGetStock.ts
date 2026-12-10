import { and, desc, eq, gt, gte, inArray, isNull, or, sql } from 'drizzle-orm';

import getClaimedBottles from '@/app/_cellar/data/getClaimedBottles';
import getListPricePerBottle from '@/app/_cellar/data/getListPricePerBottle';
import getMemberValuePerBottle from '@/app/_cellar/data/getMemberValuePerBottle';
import { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';
import db from '@/database/client';
import {
  cellarMemberships,
  logisticsShipmentItems,
  logisticsShipments,
  lwinWines,
  saleMandateLots,
  saleMandates,
  wmsLocations,
  wmsPartnerRequests,
  wmsStock,
  wmsStockMovements,
} from '@/database/schema';
import { stockOwnerProcedure } from '@/lib/trpc/procedures';

import INBOUND_SHIPMENT_STATUSES from '../utils/inboundShipmentStatuses';
import partnerMovementDetail from '../utils/partnerMovementDetail';
import partnerMovementScope from '../utils/partnerMovementScope';

/**
 * Get stock owned by the current partner
 *
 * Serves both a wine partner and a private collector: the question is the same
 * either way — what does this owner have in the warehouse — and the
 * answer is already scoped by `ownerId`.
 *
 * Returns products with quantities and location details
 *
 * @example
 *   await trpcClient.wms.partner.getStock.query();
 */
const partnerGetStock = stockOwnerProcedure.query(async ({ ctx: { partner } }) => {
  // Get stock grouped by product
  const products = await db
    .select({
      lwin18: wmsStock.lwin18,
      productName: wmsStock.productName,
      producer: wmsStock.producer,
      vintage: wmsStock.vintage,
      bottleSize: wmsStock.bottleSize,
      caseConfig: wmsStock.caseConfig,
      totalCases: sql<number>`SUM(${wmsStock.quantityCases})::int`,
      availableCases: sql<number>`SUM(${wmsStock.availableCases})::int`,
      reservedCases: sql<number>`SUM(${wmsStock.reservedCases})::int`,
      // Loose bottles from an opened case are part of the holding too
      openBottles: sql<number>`COALESCE(SUM(${wmsStock.openBottles}), 0)::int`,
      locationCount: sql<number>`COUNT(DISTINCT ${wmsStock.locationId})::int`,
      salesArrangement: wmsStock.salesArrangement,
    })
    .from(wmsStock)
    .where(
      and(
        eq(wmsStock.ownerId, partner.id),
        or(gt(wmsStock.quantityCases, 0), gt(wmsStock.openBottles, 0)),
      ),
    )
    .groupBy(
      wmsStock.lwin18,
      wmsStock.productName,
      wmsStock.producer,
      wmsStock.vintage,
      wmsStock.bottleSize,
      wmsStock.caseConfig,
      wmsStock.salesArrangement,
    )
    .orderBy(desc(sql`SUM(${wmsStock.quantityCases})`));

  // Calculate totals
  const totalCases = products.reduce((sum, p) => sum + p.totalCases, 0);
  /* A single-bottle row's "cases" are bottles, so they are counted apart */
  const fullCases = products.reduce(
    (sum, p) => sum + (p.caseConfig === 1 ? 0 : p.totalCases),
    0,
  );
  const singleBottles = totalCases - fullCases;
  const totalAvailable = products.reduce((sum, p) => sum + p.availableCases, 0);
  const totalReserved = products.reduce((sum, p) => sum + p.reservedCases, 0);

  /*
    Figures a partner can act on.

    "Available" and a 100% bar restated the case count whenever nothing was
    reserved, which is nearly always, and a "0 Reserved" card spent a quarter
    of the screen saying nothing happened. What a partner actually wants to
    know is how much wine there is, what it is worth, how fast it is going and
    what is nearly gone.
  */
  const totalBottles = products.reduce(
    (sum, p) => sum + p.totalCases * (p.caseConfig ?? 1) + p.openBottles,
    0,
  );

  // Cases at one or two: the same thresholds the row badges use, so the card
  // and the list cannot disagree about what "low" means.
  const runningLow = products.filter(
    (p) => p.availableCases > 0 && p.availableCases <= 2,
  ).length;

  // Picked over the last 30 days — the only figure here that says which way
  // the stock is moving. Scoped by the shared rule, not by the owner columns.
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

  const scope = await partnerMovementScope(partner.id);
  const [depletion] = await db
    .select({
      cases: sql<number>`COALESCE(SUM(${wmsStockMovements.quantityCases}), 0)::int`,
      bottles: sql<number>`COALESCE(SUM(${wmsStockMovements.quantityBottles}), 0)::int`,
    })
    .from(wmsStockMovements)
    .where(
      and(
        scope.condition,
        inArray(wmsStockMovements.movementType, ['pick', 'dispatch']),
        gte(wmsStockMovements.performedAt, thirtyDaysAgo),
      ),
    );

  // Get location breakdown for each product
  const stockByLocation = await db
    .select({
      // The parcel's own identity. A location id identifies a bay, and several
      // parcels can share one, so an action aimed at "this case" needs this.
      stockId: wmsStock.id,
      lwin18: wmsStock.lwin18,
      locationId: wmsStock.locationId,
      locationCode: wmsLocations.locationCode,
      quantityCases: wmsStock.quantityCases,
      availableCases: wmsStock.availableCases,
      reservedCases: wmsStock.reservedCases,
      lotNumber: wmsStock.lotNumber,
      receivedAt: wmsStock.receivedAt,
      expiryDate: wmsStock.expiryDate,
      /*
        Whether this parcel is currently sellable. The cellar could not show a
        member their own hold state at all before, so wine they had offered and
        wine they were keeping looked identical on the screen where they decide
        between the two.
      */
      notForSale: wmsStock.notForSale,
      /*
        Where the parcel came from: the city and country the shipment that
        brought it left from. Members asked to see where each wine came from
        and when; the date is receivedAt above.
      */
      originCity: logisticsShipments.originCity,
      originCountry: logisticsShipments.originCountry,
    })
    .from(wmsStock)
    .innerJoin(wmsLocations, eq(wmsStock.locationId, wmsLocations.id))
    .leftJoin(logisticsShipments, eq(wmsStock.shipmentId, logisticsShipments.id))
    .where(and(eq(wmsStock.ownerId, partner.id), gt(wmsStock.quantityCases, 0)))
    .orderBy(wmsStock.lwin18, wmsLocations.locationCode);

  /*
    The mandate a parcel sits under, when it has one. Read separately rather
    than joined so a parcel with no mandate — which is most of a cellar — costs
    nothing, and so the wine query keeps returning one row per parcel.
  */
  const mandateLots = await db
    .select({
      stockId: saleMandateLots.stockId,
      bottles: saleMandateLots.bottlesRemaining,
      mandateId: saleMandates.id,
      mandateNumber: saleMandates.mandateNumber,
      status: saleMandates.status,
      askPerBottleUsd: saleMandates.askPerBottleUsd,
    })
    .from(saleMandateLots)
    .innerJoin(saleMandates, eq(saleMandates.id, saleMandateLots.mandateId))
    .where(
      and(
        eq(saleMandates.ownerId, partner.id),
        inArray(saleMandates.status, [
          'offered',
          'listed',
          'placed',
          'partially_sold',
        ]),
      ),
    );

  const mandateByStock = new Map(
    mandateLots.map((lot) => [lot.stockId, lot]),
  );

  /*
    Bottles already promised to an open offer or delivery. The server refuses
    to commit them twice; sending the figure lets the screen show what is
    actually free instead of a number the server will then turn down.
  */
  const claimedByStock = await getClaimedBottles(
    stockByLocation.map((stock) => stock.stockId),
  );

  /*
    Single bottles left when a case was opened, and the case they came from.
    The singles row carries no link to its case; the movement that created it
    names the pack, at the same code, bay and lot. Lets the cellar say "from an
    opened 3-bottle case" instead of a bare row that appeared from nowhere.
  */
  const singles = stockByLocation.filter((stock) => stock.lwin18.split('-')[2] === '01');
  const openedFrom = singles.length
    ? await db
        .select({
          lwin18: wmsStockMovements.lwin18,
          locationId: wmsStockMovements.toLocationId,
          lotNumber: wmsStockMovements.lotNumber,
          notes: wmsStockMovements.notes,
        })
        .from(wmsStockMovements)
        .where(
          and(
            eq(wmsStockMovements.movementType, 'repack_in'),
            eq(wmsStockMovements.reasonCode, 'split_case'),
            inArray(
              wmsStockMovements.lwin18,
              [...new Set(singles.map((stock) => stock.lwin18))],
            ),
          ),
        )
    : [];
  const openedPackByParcel = new Map<string, number>();
  for (const row of openedFrom) {
    const pack = Number(row.notes?.match(/cracked (\d+)-pack/)?.[1]);
    if (pack > 1) openedPackByParcel.set([row.lwin18, row.locationId, row.lotNumber ?? ''].join('|'), pack);
  }

  const stockWithSaleState = stockByLocation.map((stock) => ({
    ...stock,
    mandate: mandateByStock.get(stock.stockId) ?? null,
    claimedBottles: claimedByStock.get(stock.stockId) ?? 0,
    openedFromPack:
      openedPackByParcel.get([stock.lwin18, stock.locationId, stock.lotNumber ?? ''].join('|')) ?? null,
  }));

  // Group locations by LWIN
  const locationsByLwin = new Map<string, typeof stockWithSaleState>();
  for (const stock of stockWithSaleState) {
    const existing = locationsByLwin.get(stock.lwin18) ?? [];
    existing.push(stock);
    locationsByLwin.set(stock.lwin18, existing);
  }

  // Get recent movements for this partner's stock (inbound + outbound)
  const recentMovements = await db
    .select({
      id: wmsStockMovements.id,
      movementNumber: wmsStockMovements.movementNumber,
      movementType: wmsStockMovements.movementType,
      productName: wmsStockMovements.productName,
      lwin18: wmsStockMovements.lwin18,
      quantityCases: wmsStockMovements.quantityCases,
      fromOwnerId: wmsStockMovements.fromOwnerId,
      toOwnerId: wmsStockMovements.toOwnerId,
      reasonCode: wmsStockMovements.reasonCode,
      performedAt: wmsStockMovements.performedAt,
    })
    .from(wmsStockMovements)
    .where(
      or(
        eq(wmsStockMovements.toOwnerId, partner.id),
        eq(wmsStockMovements.fromOwnerId, partner.id),
      ),
    )
    .orderBy(desc(wmsStockMovements.performedAt))
    .limit(50)
    /*
      Staff notes name distributors and who bottles went to; a client sees a
      safe description in its place (partnerMovementDetail), never the notes.
    */
    .then((rows) =>
      rows.map(({ reasonCode, ...row }) => ({ ...row, notes: partnerMovementDetail(row.movementType, reasonCode) })),
    );

  /*
    What the wine cost when it was imported — the figure on the import
    documents, not a market valuation. C&C does not value collections, so this
    is labelled as what it is: the recorded import cost, which is also what an
    insurance declaration is built from.

    Preferring the pricing record and falling back to the most recent shipment
    line mirrors how the Pricing Manager resolves the same number.
  */
  /*
    One lookup, shared with the release quote. These were separate queries that
    disagreed: this one fell back to the shipment cost without a pricing row and
    the quote did not, so a member's cellar showed a value per bottle while the
    release it priced valued the same wine at nothing.
  */
  /*
    Wine the member bought from us is valued at what they paid. Its import
    value is our cost, and sending that to their browser showed our margin.
  */
  const costByLwin = await getMemberValuePerBottle(
    partner.id,
    products.map((product) => product.lwin18),
    { ownOnly: partner.type !== 'private_collector' },
  );

  /*
    An indicative value for private cellar members: our own in-bond list price
    where we list the wine today, otherwise the value above. Computed here on the
    server, and only for members — a wine partner looking at its own stock is
    not shown what we sell it for.
  */
  const [membership] = await db
    .select({ id: cellarMemberships.id })
    .from(cellarMemberships)
    .where(eq(cellarMemberships.partnerId, partner.id))
    .limit(1);

  const isCellarMember =
    partner.type === 'private_collector' || membership !== undefined;

  const listByLwin = isCellarMember
    ? await getListPricePerBottle(products.map((product) => product.lwin18))
    : new Map<string, number>();

  /*
    Region and country from the LWIN reference, keyed on the wine's first
    seven digits, so a member's phone can group the collection by region.
  */
  const lwin7Of = (lwin18: string) => lwin18.replace(/\D/g, '').slice(0, 7);
  const lwin7s = [...new Set(products.map((product) => lwin7Of(product.lwin18)).filter((code) => code.length === 7))];
  const placeByLwin7 = new Map(
    (lwin7s.length
      ? await db
          .select({ lwin: lwinWines.lwin, region: lwinWines.region, country: lwinWines.country })
          .from(lwinWines)
          .where(inArray(lwinWines.lwin, lwin7s))
      : []
    ).map((row) => [row.lwin, row]),
  );

  /*
    Wine bought and shipped but not yet received owns no warehouse row, so it
    was invisible here — a collector who has just bought sees nothing at all
    until it lands, which is exactly when they most want to look.

    A line is theirs when it names them as its owner, or when the shipment is
    theirs and the line names nobody else: a member's wine travelling on a
    C&C or shared shipment shows, and another member's lines on theirs do not.
  */
  const inbound = await db
    .select({
      lwin18: logisticsShipmentItems.lwin,
      productName: logisticsShipmentItems.productName,
      producer: logisticsShipmentItems.producer,
      vintage: logisticsShipmentItems.vintage,
      bottlesPerCase: logisticsShipmentItems.bottlesPerCase,
      cases: logisticsShipmentItems.cases,
      totalBottles: logisticsShipmentItems.totalBottles,
      shipmentNumber: logisticsShipments.shipmentNumber,
      status: logisticsShipments.status,
      eta: logisticsShipments.eta,
    })
    .from(logisticsShipmentItems)
    .innerJoin(
      logisticsShipments,
      eq(logisticsShipmentItems.shipmentId, logisticsShipments.id),
    )
    .where(
      and(
        or(
          eq(logisticsShipmentItems.overrideOwnerId, partner.id),
          and(
            eq(logisticsShipments.partnerId, partner.id),
            or(
              isNull(logisticsShipmentItems.overrideOwnerId),
              eq(logisticsShipmentItems.overrideOwnerId, partner.id),
            ),
          ),
        ),
        eq(logisticsShipments.type, 'inbound'),
        inArray(logisticsShipments.status, [...INBOUND_SHIPMENT_STATUSES]),
      ),
    )
    .orderBy(logisticsShipments.eta);

  /*
    Requests already open against this cellar.

    Without them the screen can only tell a member about their own request by
    refusing a second one, which is feedback delivered as an error.
  */
  const openRequests = await db
    .select({
      stockId: wmsPartnerRequests.stockId,
      requestNumber: wmsPartnerRequests.requestNumber,
      requestType: wmsPartnerRequests.requestType,
      status: wmsPartnerRequests.status,
      requestedAt: wmsPartnerRequests.requestedAt,
    })
    .from(wmsPartnerRequests)
    .where(
      and(
        eq(wmsPartnerRequests.partnerId, partner.id),
        eq(wmsPartnerRequests.status, 'pending'),
      ),
    )
    .orderBy(desc(wmsPartnerRequests.requestedAt));

  return {
    partner: {
      id: partner.id,
      /*
        businessName, not companyName — the latter is a users column and does
        not exist here, so this read was silently undefined and the cellar
        heading fell through to its placeholder. That placeholder was the word
        "Your cellar", which the tab above it already said.
      */
      name: partner.businessName,
      // A collector's screen is their cellar; a partner's is their stock.
      type: partner.type,
    },
    summary: {
      totalCases,
      fullCases,
      singleBottles,
      availableCases: totalAvailable,
      reservedCases: totalReserved,
      productCount: products.length,
      totalBottles,
      runningLow,
      casesPickedLast30: depletion?.cases ?? 0,
      bottlesPickedLast30: depletion?.bottles ?? 0,
      inboundCases: inbound.reduce((sum, line) => sum + (line.cases ?? 0), 0),
      // The next arrival still ahead; a date already passed says only that it is late
      nextEta: inbound.find((line) => line.eta && line.eta.getTime() > Date.now())?.eta ?? null,
      /*
        What the wine cost on import, not a market valuation — C&C does not
        value collections, and an insurance declaration is built from this.
        The count of wines without a recorded cost travels with it, because a
        total drawn from two thirds of the stock should say so.
      */
      importValueUsd:
        Math.round(
          products.reduce((sum, product) => {
            const cost = costByLwin.get(lwinPakKeyOf(product.lwin18));
            if (!cost) return sum;
            return (
              sum +
              cost *
                (product.totalCases * (product.caseConfig ?? 1) +
                  product.openBottles)
            );
          }, 0) * 100,
        ) / 100,
      productsWithoutCost: products.filter(
        (product) => !costByLwin.get(lwinPakKeyOf(product.lwin18)),
      ).length,
    },
    products: products.map((product) => ({
      ...product,
      region: placeByLwin7.get(lwin7Of(product.lwin18))?.region ?? null,
      country: placeByLwin7.get(lwin7Of(product.lwin18))?.country ?? null,
      locations: locationsByLwin.get(product.lwin18) ?? [],
      costPerBottle:
        costByLwin.get(lwinPakKeyOf(product.lwin18)) ?? null,
      ...(isCellarMember && {
        indicativePerBottle:
          listByLwin.get(lwinPakKeyOf(product.lwin18)) ??
          costByLwin.get(lwinPakKeyOf(product.lwin18)) ??
          null,
        indicativeFromList: listByLwin.has(lwinPakKeyOf(product.lwin18)),
      }),
    })),
    inbound,
    openRequests,
    recentMovements,
  };
});

export default partnerGetStock;
