import { inArray, sql } from 'drizzle-orm';

import { pricingLotShipmentCost } from '@/app/_wms/utils/lotShipmentCost';
import lwinPakKey from '@/app/_wms/utils/lwinPakKey';
import ownerPricingJoin from '@/app/_wms/utils/ownerPricingJoin';
import ownerPricingReady from '@/app/_wms/utils/ownerPricingReady';
import priceListPrice from '@/app/_wms/utils/priceListPrice';
import stockPricingInput from '@/app/_wms/utils/stockPricingInput';
import stockPricingSelect from '@/app/_wms/utils/stockPricingSelect';
import db from '@/database/client';
import {
  wmsOwnerPricingSettings,
  wmsProductPricing,
  wmsStock,
} from '@/database/schema';

/**
 * The in-bond price an offer's wine lists at, per stock row
 *
 * The consignment screen showed the member's ask grossed up at 5% as "lists
 * at", but the list takes the Pricing Manager's in-bond price and uses the
 * grossed-up ask only as a floor beneath it (priceListPrice). Ihab's En la
 * Place showed $66.32 there and $70.00 on the trade list (Sophie, 9 Dec
 * 2026). Priced here with the list's own function, before the offer is
 * accepted, so the figure shown is the figure that will list.
 *
 * @example
 *   const prices = await getMandateListPrices([lot.stockId], 63);
 *
 * @param stockIds - The stock rows the offers' lots sit on
 * @returns In-bond price per bottle per stock row, before any ask floor
 */
const getMandateListPrices = async (stockIds: string[]) => {
  const result = new Map<string, number>();

  if (stockIds.length === 0) return result;

  const rows = await db
    .select({
      stockId: wmsStock.id,
      ...stockPricingSelect,
    })
    .from(wmsStock)
    .leftJoin(
      wmsProductPricing,
      sql`${lwinPakKey(wmsProductPricing.lwin18)} = ${lwinPakKey(wmsStock.lwin18)}`,
    )
    .leftJoin(ownerPricingJoin(await ownerPricingReady()), sql`true`)
    .leftJoin(pricingLotShipmentCost, sql`true`)
    .leftJoin(
      wmsOwnerPricingSettings,
      sql`${wmsOwnerPricingSettings.ownerId} = ${wmsStock.ownerId}`,
    )
    .where(inArray(wmsStock.id, stockIds))
    .groupBy(wmsStock.id);

  for (const row of rows) {
    const { ibPerBottle } = priceListPrice([stockPricingInput(row)]);

    if (ibPerBottle > 0) {
      result.set(row.stockId, Math.max(result.get(row.stockId) ?? 0, ibPerBottle));
    }
  }

  return result;
};

export default getMandateListPrices;
