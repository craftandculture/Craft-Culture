import { and } from 'drizzle-orm';

import wineKey from '@/app/_distribution/utils/wineKey';
import PRICE_LIST_RATES from '@/app/_wms/constants/priceListRates';
import findStockCounterDrift from '@/app/_wms/data/findStockCounterDrift';
import getCollectorStockHolds from '@/app/_wms/data/getCollectorStockHolds';
import getLedgerStockDiffs from '@/app/_wms/data/getLedgerStockDiffs';
import getStockValuationRows from '@/app/_wms/data/getStockValuationRows';
import onPriceListConditions from '@/app/_wms/utils/onPriceListConditions';
import pricePricingManagerRow from '@/app/_wms/utils/pricePricingManagerRow';
import pricingRowFlags from '@/app/_wms/utils/pricingRowFlags';
import loadCleanupInputs from '@/app/_zohoCodes/data/loadCleanupInputs';
import planSkuCleanup from '@/app/_zohoCodes/utils/planSkuCleanup';
import db, { client } from '@/database/client';
import { wmsStock } from '@/database/schema';
import logger from '@/utils/logger';

import type {
  StockCheckInputs,
  StockCheckLabelCount,
  StockCheckLwinWine,
  StockCheckProduct,
  StockCheckShipment,
  StockCheckStockRow,
} from '../types/StockCheck';

const DAY = 24 * 60 * 60 * 1000;

/** The day the optional repack photo step went live: older repacks never had one */
const REPACK_PHOTO_LAUNCH = '2026-12-29T00:00:00.000Z';

type StockRowRaw = Omit<StockCheckStockRow, 'createdAt'> & { createdAt: Date | string };

/** Repacks, with whether each has a photo when the column exists */
const loadRepacks = async () => {
  const [column] = await client<{ present: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'wms_repacks' AND column_name = 'photos'
    ) AS present
  `;
  const hasPhotos = Boolean(column?.present);

  const rows = await client<
    {
      id: string;
      repackNumber: string;
      sourceStockId: string | null;
      targetStockId: string | null;
      target2StockId: string | null;
      performedAt: Date;
      reversed: boolean;
      hasPhoto: boolean | null;
    }[]
  >`
    SELECT id, repack_number AS "repackNumber", source_stock_id AS "sourceStockId",
           target_stock_id AS "targetStockId", target2_stock_id AS "target2StockId",
           performed_at AS "performedAt", reversed_at IS NOT NULL AS reversed,
           ${
             hasPhotos
               ? client`CASE WHEN jsonb_typeof(photos) = 'array' THEN jsonb_array_length(photos) > 0 ELSE false END`
               : client`NULL::boolean`
           } AS "hasPhoto"
      FROM wms_repacks
  `;

  return rows.map((row) => ({
    id: row.id,
    repackNumber: row.repackNumber,
    sourceStockId: row.sourceStockId,
    targetStockIds: [row.targetStockId, row.target2StockId].filter((id): id is string => !!id),
    performedAt: new Date(row.performedAt).toISOString(),
    hasPhoto: row.hasPhoto,
    reversed: row.reversed,
  }));
};

/**
 * Listed holdings the Pricing Manager would flag: no cost, no price, or at
 * or below cost
 *
 * "Listed" is stock a customer may buy (onPriceListConditions, less any row
 * held for its owner). Each holding is priced by pricePricingManagerRow at
 * the price list's rates and judged by pricingRowFlags, so the counts agree
 * with the Pricing Manager's chips.
 */
const loadPricingIssues = async () => {
  const sellable = await db
    .select({
      id: wmsStock.id,
      ownerId: wmsStock.ownerId,
      lwin18: wmsStock.lwin18,
      notForSale: wmsStock.notForSale,
      pickOnly: wmsStock.pickOnly,
      productName: wmsStock.productName,
    })
    .from(wmsStock)
    .where(and(...onPriceListConditions()));

  const holds = await getCollectorStockHolds(sellable);
  const names = new Map<string, string>();
  for (const row of sellable) {
    if (!holds.isHeld(row)) names.set(`${row.lwin18}|${row.ownerId}`, row.productName);
  }

  const valued = await getStockValuationRows();

  return valued.flatMap((row) => {
    const name = names.get(`${row.lwin18}|${row.ownerId}`);
    if (!name) return [];
    const priced = pricePricingManagerRow(row, PRICE_LIST_RATES);
    const flags = pricingRowFlags(priced);
    if (!flags.noCost && !flags.unpriced && !flags.belowCost) return [];

    return [
      {
        lwin18: row.lwin18,
        ownerId: row.ownerId,
        ownerName: row.ownerName ?? null,
        productName: name,
        noCost: flags.noCost,
        unpriced: flags.unpriced,
        belowCost: flags.belowCost,
        landed: priced.landed ?? null,
        sellPrice: priced.sellPrice ?? null,
      },
    ];
  });
};

/** How many Zoho code clean-up items are waiting; null when Zoho cannot be read */
const loadZohoCleanupCount = async () => {
  try {
    const { items, ctx } = await loadCleanupInputs();
    return planSkuCleanup(items, ctx).length;
  } catch (error) {
    logger.error('[StockCheck] Zoho codes could not be read; skipping that check', {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
};

/**
 * Load everything the stock checks read, once per run
 *
 * Read-only. Member-owned rows are put through getCollectorStockHolds so the
 * "member's wine for sale" check judges an open offer exactly as release and
 * pick do.
 *
 * @example
 *   const plan = planStockChecks(await loadStockCheckInputs());
 *
 * @param now - The moment to judge by
 * @returns The run's inputs
 */
const loadStockCheckInputs = async (now = new Date()): Promise<StockCheckInputs> => {
  const [stockRaw, shipments, lwinWines, products, labelCounts, transfers] = await Promise.all([
    client<StockRowRaw[]>`
      SELECT s.id, s.lwin18, s.owner_id AS "ownerId", s.owner_name AS "ownerName",
             p.type::text AS "ownerType", s.product_name AS "productName", s.producer,
             s.vintage, s.category, s.case_config AS "caseConfig", s.bottle_size AS "bottleSize",
             s.quantity_cases AS "quantityCases", COALESCE(s.open_bottles, 0) AS "openBottles",
             s.reserved_cases AS "reservedCases", s.available_cases AS "availableCases",
             s.re_export_boe_number AS "reExportBoeNumber", s.lot_number AS "lotNumber",
             s.shipment_id AS "shipmentId", s.not_for_sale AS "notForSale", s.pick_only AS "pickOnly",
             s.location_id AS "locationId", l.location_code AS "locationCode",
             l.location_type::text AS "locationType", s.created_at AS "createdAt"
        FROM wms_stock s
        LEFT JOIN wms_locations l ON l.id = s.location_id
        LEFT JOIN partners p ON p.id = s.owner_id
    `,
    client<StockCheckShipment[]>`
      SELECT id, shipment_number AS "shipmentNumber", partner_id AS "partnerId",
             status::text AS status, re_export_boe_number AS "reExportBoeNumber"
        FROM logistics_shipments
       WHERE id IN (SELECT DISTINCT shipment_id FROM wms_stock WHERE shipment_id IS NOT NULL)
    `,
    client<StockCheckLwinWine[]>`
      SELECT lwin AS "lwin7", display_name AS "displayName", producer_title AS "producerTitle",
             producer_name AS "producerName", region, country
        FROM lwin_wines
       WHERE lwin IN (SELECT DISTINCT SUBSTRING(lwin18 FROM 1 FOR 7) FROM wms_stock)
    `,
    client<StockCheckProduct[]>`
      SELECT id, lwin18, region, country
        FROM products
       WHERE lwin18 IN (
         SELECT DISTINCT lwin18 FROM wms_stock WHERE quantity_cases > 0 OR open_bottles > 0
       )
    `,
    client<StockCheckLabelCount[]>`
      SELECT lwin18, current_location_id AS "locationId", COUNT(*)::int AS active,
             ARRAY_AGG(id::text ORDER BY id) AS "labelIds"
        FROM wms_case_labels
       WHERE is_active IS TRUE AND open_bottles IS NULL AND current_location_id IS NOT NULL
       GROUP BY lwin18, current_location_id
    `,
    client<{ toOwnerId: string; lwin18: string }[]>`
      SELECT DISTINCT to_owner_id AS "toOwnerId", lwin18
        FROM wms_stock_movements
       WHERE movement_type = 'ownership_transfer' AND to_owner_id IS NOT NULL
    `,
  ]);

  const stock: StockCheckStockRow[] = stockRaw.map((row) => ({
    ...row,
    quantityCases: Number(row.quantityCases),
    openBottles: Number(row.openBottles),
    reservedCases: Number(row.reservedCases),
    availableCases: Number(row.availableCases),
    createdAt: new Date(row.createdAt).toISOString(),
  }));

  // A member's row is held unless a live offer covers it (as if marked not for sale)
  const collectorRows = stock.filter((row) => row.ownerType === 'private_collector');
  const collectorHolds = await getCollectorStockHolds(
    collectorRows.map((row) => ({ id: row.id, ownerId: row.ownerId, lwin18: row.lwin18, notForSale: true, pickOnly: false })),
  );

  const [counterDrift, ledgerDiffs, repacks, pricingIssues, zohoCleanupCount] = await Promise.all([
    findStockCounterDrift(),
    getLedgerStockDiffs(),
    loadRepacks(),
    loadPricingIssues(),
    loadZohoCleanupCount(),
  ]);

  const since = new Date(Math.max(now.getTime() - 30 * DAY, new Date(REPACK_PHOTO_LAUNCH).getTime()));

  return {
    stock,
    shipments,
    lwinWines,
    products,
    labelCounts,
    counterDrift,
    ledgerDiffs,
    repacks,
    ownershipTransfers: transfers.map((t) => `${t.toOwnerId}|${wineKey(t.lwin18)}`),
    unofferedCollectorStockIds: collectorRows
      .filter((row) => collectorHolds.isHeld({ id: row.id, ownerId: row.ownerId, lwin18: row.lwin18, notForSale: true, pickOnly: false }))
      .map((row) => row.id),
    pricingIssues,
    zohoCleanupCount,
    repackPhotoSince: since.toISOString(),
  };
};

export default loadStockCheckInputs;
