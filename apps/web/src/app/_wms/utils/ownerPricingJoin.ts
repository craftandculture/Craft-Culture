import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import { wmsProductPricing, wmsStock } from '@/database/schema';

import inboundLineKey from './inboundLineKey';
import inboundLineOwner from './inboundLineOwner';
import inboundSharedRowIsOwn from './inboundSharedRowIsOwn';
import lwinPakKey from './lwinPakKey';

/** Column on `wms_owner_product_pricing` for each field read through it */
const COLUMNS = {
  importPricePerBottle: 'import_price_per_bottle',
  costOverridePerBottle: 'cost_override_per_bottle',
  logisticsPerBottle: 'logistics_per_bottle',
  transferPricePerBottle: 'transfer_price_per_bottle',
  sellingPricePerBottle: 'selling_price_per_bottle',
  sellMarginPct: 'sell_margin_pct',
  b2bMarginPct: 'b2b_margin_pct',
  pcMarginPct: 'pc_margin_pct',
} as const;

export type OwnerPricedField = keyof typeof COLUMNS;

/**
 * The stock owner's own pricing row of this wine, as a lateral join (`opp`)
 *
 * Joined beside `wms_product_pricing` wherever stock is priced, with
 * `.leftJoin(ownerPricingJoin(ready), sql\`true\`)`. Every column it adds is
 * prefixed `opp_`, so none can shadow a bare column name elsewhere in the
 * query (a clash of exactly that kind once emptied the price list). When the table is not
 * there yet the join is an empty row of the same shape, so the query never
 * names a table that does not exist — the failure that once emptied the
 * Pricing Manager.
 *
 * Stock rows are matched on their own owner and wine. In-transit lines pass
 * `'inbound'`: the owner is the line's own (`inboundLineOwner`: its override
 * owner, else the shipment's partner) and the wine is `inboundLineKey()`, the
 * key in-transit edits are written under, so a line with no LWIN finds them.
 * Those lines once read only the shared row, so a wine Cru Wine also held
 * showed Cru's override and freight on Jon de Jager's consignment, and the
 * figures saved for Jon never appeared (Dec 2026).
 *
 * It also says whether the shared row may be read at all (`opp_shared_ok`).
 * For stock it always may, as before. An in-transit owner with no row of
 * their own may read it only when nobody else holds the wine
 * (`inboundSharedRowIsOwn`); otherwise the shared row is someone else's.
 *
 * Always exactly one row (the owner's row is left-joined onto a single row),
 * so `opp_shared_ok` is there even when the owner has no row.
 *
 * @example
 *   .leftJoin(ownerPricingJoin(await ownerPricingReady()), sql`true`)
 *
 * @param ready - Whether `wms_owner_product_pricing` exists
 * @param scope - `'stock'` (default) or `'inbound'` for in-transit lines
 * @returns The lateral join fragment
 */
const ownerPricingJoin = (ready: boolean, scope: 'stock' | 'inbound' = 'stock') => {
  const owner: SQL =
    scope === 'inbound' ? inboundLineOwner() : sql`${wmsStock.ownerId}`;
  const pakKey =
    scope === 'inbound' ? inboundLineKey() : lwinPakKey(wmsStock.lwin18);
  const sharedOk =
    scope === 'inbound' ? inboundSharedRowIsOwn(owner, pakKey) : sql`true`;

  return ready
    ? sql`LATERAL (
        SELECT o.id AS opp_id, ${sql.raw(
          Object.values(COLUMNS)
            .map((column) => `o.${column} AS opp_${column}`)
            .join(', '),
        )}, ${sharedOk} AS opp_shared_ok
        FROM (SELECT 1) AS opp_one
        LEFT JOIN wms_owner_product_pricing o
          ON o.owner_id = ${owner}
         AND o.pak_key = ${pakKey}
        LIMIT 1
      ) opp`
    : sql`LATERAL (
        SELECT NULL::uuid AS opp_id, ${sql.raw(
          Object.values(COLUMNS)
            .map((column) => `NULL::float8 AS opp_${column}`)
            .join(', '),
        )}, ${sharedOk} AS opp_shared_ok
      ) opp`;
};

/**
 * A pricing field as the stock owner sees it: their own row where they have
 * one, otherwise the wine's shared row
 *
 * The whole owner row stands in, not field by field: once a shared wine is
 * forked an owner clearing an override means cleared, not "inherit Ihab's".
 * Where the shared row is another owner's (`opp_shared_ok` false) the field
 * is empty.
 *
 * @example
 *   sql`MAX(${ownerPriced('costOverridePerBottle')})`
 *
 * @param field - The pricing field
 * @returns The SQL for it
 */
export const ownerPriced = (field: OwnerPricedField) =>
  sql`(CASE WHEN opp.opp_id IS NOT NULL THEN opp.${sql.raw(`opp_${COLUMNS[field]}`)} WHEN opp.opp_shared_ok IS FALSE THEN NULL ELSE ${wmsProductPricing[field]} END)`;

/**
 * The wine's release as this owner sees it: the shared row's release, unless
 * that row is another owner's (see `opp_shared_ok`)
 *
 * Release lives only on the shared row, so for an in-transit line of a wine
 * someone else also holds, nobody can tell whose release it is. It used to
 * count for everyone: C&C releasing its own stock published a client's
 * consignment. It now counts only for the owner the row can belong to.
 */
export const ownerReleasedAt = () =>
  sql`(CASE WHEN opp.opp_shared_ok IS FALSE THEN NULL ELSE ${wmsProductPricing.pricingReleasedAt} END)`;

export default ownerPricingJoin;
