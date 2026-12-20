import { sql } from 'drizzle-orm';

import {
  wmsOwnerPricingSettings,
  wmsStock,
} from '@/database/schema';

import lwinPakKey from './lwinPakKey';
import { ownerPriced } from './ownerPricingJoin';

/**
 * Everything a price is built from, for one wine held by one owner
 *
 * The Pricing Manager and the price lists both select these, so the two can
 * only ever be fed the same figures. They used not to: the price list grouped
 * by wine alone and took the highest of each input across every lot and every
 * owner, so it priced one owner's import with another's margin, and a wine
 * bought twice took the dearer invoice where the Pricing Manager took the
 * newest. A wine whose list price differed from its Pricing Manager price was
 * the result.
 *
 * Use in a query over `wms_stock` grouped by `(lwin18, owner_id)`, joined to
 * `wms_product_pricing` pack-agnostically, `ownerPricingJoin` (`opp`),
 * `wms_owner_pricing_settings` on the owner and `pricingLotShipmentCost`
 * (`ship`), which gives every row of the group the same cost lot whatever
 * rows the query keeps.
 * Turn the result into a price with `stockPricingInput` and then
 * `pricePricingManagerRow`.
 *
 * @example
 *   db.select({ lwin18: wmsStock.lwin18, ...stockPricingSelect })
 *     .from(wmsStock)
 *     // …the joins above…
 *     .groupBy(wmsStock.lwin18, wmsStock.ownerId);
 */
const stockPricingSelect = {
  /*
    The pricing lot's paid and landed cost. With pricingLotShipmentCost every
    row of the group carries the same lot, so taking the first is the lot;
    with the per-row lotShipmentCost it is the newest kept row's.
  */
  lotProductCost: sql<
    number | null
  >`(array_agg(ship.product_cost ORDER BY ${wmsStock.receivedAt} DESC NULLS LAST))[1]`,
  lotLandedCost: sql<
    number | null
  >`(array_agg(ship.landed_cost ORDER BY ${wmsStock.receivedAt} DESC NULLS LAST))[1]`,
  lotOwnLine: sql<
    boolean | null
  >`(array_agg(ship.own_line ORDER BY ${wmsStock.receivedAt} DESC NULLS LAST))[1]`,
  /*
    The owner sells on commission (Alain: paid a share of each sale price,
    cons_owners.payout_rule 'invoice_share'). Their supplier invoice is what
    they paid for their cellar years ago, not a cost to us, so a typed import
    price wins over it and the cell stays editable.
  */
  ownerOnCommission: sql<boolean | null>`bool_or(${wmsStock.ownerId} IN (
    SELECT co.partner_id FROM cons_owners co
    WHERE co.payout_rule = 'invoice_share' AND co.partner_id IS NOT NULL
  ))`,
  category: sql<string | null>`MAX(${wmsStock.category})`,
  /* 1 when Craft & Culture owns the stock: the $22.50 wine logistics fallback */
  isCraftCulture: sql<number>`MAX(CASE WHEN ${wmsStock.ownerName} ILIKE '%craft%culture%' THEN 1 ELSE 0 END)::int`,
  /* 1 for Cru Wine / Crurated, whose transfer fee defaults to $0, not $2.50 */
  isZeroTransferOwner: sql<number>`MAX(CASE WHEN ${wmsStock.ownerName} ILIKE '%cru wine%' OR ${wmsStock.ownerName} ILIKE '%crurated%' THEN 1 ELSE 0 END)::int`,
  importPricePerBottle: sql<
    number | null
  >`MAX(${ownerPriced('importPricePerBottle')})`,
  costOverridePerBottle: sql<
    number | null
  >`MAX(${ownerPriced('costOverridePerBottle')})`,
  /* Per-line logistics override ($/btl); null = live freight or fallback */
  lineLogistics: sql<
    number | null
  >`MAX(${ownerPriced('logisticsPerBottle')})`,
  /* Per-line FZ→mainland transfer fee ($/btl); null = the owner's default */
  transferPricePerBottle: sql<
    number | null
  >`MAX(${ownerPriced('transferPricePerBottle')})`,
  sellingPricePerBottle: sql<
    number | null
  >`MAX(${ownerPriced('sellingPricePerBottle')})`,
  /* A spirit's old single margin, read as its In Bond margin */
  sellMarginPct: sql<number | null>`MAX(${ownerPriced('sellMarginPct')})`,
  /*
    A PC price typed for this owner in the old per-owner table, matched
    pack-agnostically. PC prices are now saved on the owner's pricing row;
    this is read so none typed before that is lost.
  */
  ownerPcPrice: sql<number | null>`MAX((
    SELECT MAX(op.pc_selling_price_per_bottle) FROM wms_owner_pricing op
     WHERE ${lwinPakKey(sql`op.lwin18`)} = ${lwinPakKey(wmsStock.lwin18)}
       AND op.owner_id = ${wmsStock.ownerId}
  ))`,
  /* Margins typed on this line, which beat the owner's rates */
  b2bMarginPct: sql<number | null>`MAX(${ownerPriced('b2bMarginPct')})`,
  pcMarginPct: sql<number | null>`MAX(${ownerPriced('pcMarginPct')})`,
  /* The owner's own rates; null when the owner has set none */
  ownerLogistics: sql<
    number | null
  >`MAX(${wmsOwnerPricingSettings.logisticsPerBottle})`,
  ownerInbondPct: sql<
    number | null
  >`MAX(${wmsOwnerPricingSettings.inbondMarginPct})`,
  ownerPcPct: sql<number | null>`MAX(${wmsOwnerPricingSettings.pcMarginPct})`,
};

export default stockPricingSelect;
