import { client } from '@/database/client';

import getDailyOutletSales from './getDailyOutletSales';

/**
 * Is this City Drinks line Open Cellar stock?
 *
 * The same test the Open Cellar dashboard applies to City Drinks' live feed
 * (cc-marketing-site api/cd-stock.js): every wine in their Crurated collection
 * carries a W-family code or the single S code, and is consigned. A bought wine
 * whose code starts with W by coincidence (WI04844, a Tignanello) is theirs.
 */
const isOpenCellar = (ourCode: string | null, regime: string | null) =>
  /^[WS]/.test((ourCode ?? '').toUpperCase()) && regime === 'consigned';

const squash = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');

interface LatestRow {
  outletCode: string;
  ourCode: string | null;
  regime: string | null;
  productName: string | null;
  held: number;
  sold30: number | null;
}

/**
 * Open Cellar's day-by-day sales at City Drinks, from the stored daily counts
 *
 * The Open Cellar dashboard used to work out sales in the browser, by comparing
 * City Drinks' stock with the last time that same browser pressed Update. Sales
 * were only seen when someone had the page open, arrived lumped onto that day,
 * and differed from one browser to the next. This reads the counts the Index
 * stores every night instead, through the same calculation as the #cd-sales
 * report, so the dashboard and Slack always give the same figure.
 *
 * Also returns the latest stored count per wine, so the dashboard can show
 * today's movement since that count, marked provisional.
 *
 * @example
 *   const sales = await getOpenCellarDailySales(90);
 *
 * @param days - How many daily counts to read back
 * @returns Days newest first, each with its Open Cellar wines sold
 */
const getOpenCellarDailySales = async (days: number) => {
  const [outlet] = await client<{ id: string }[]>`
    SELECT id FROM cons_outlets
    WHERE is_active AND connector = 'api' AND name ILIKE '%city drinks%'
    ORDER BY name
    LIMIT 1
  `;

  if (!outlet) return null;

  const latest = await client<LatestRow[]>`
    SELECT UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) AS "outletCode",
           MIN(our_code) AS "ourCode",
           MIN(regime) AS regime,
           MIN(product_name) AS "productName",
           SUM(bottles_on_hand)::float8 AS held,
           MAX(sold_last_30d)::float8 AS sold30
    FROM cons_snapshots
    WHERE outlet_id = ${outlet.id}
      AND taken_at = (SELECT MAX(taken_at) FROM cons_snapshots WHERE outlet_id = ${outlet.id})
    GROUP BY 1
  `;

  /*
    Which of their codes are Open Cellar, from every count in the window and
    not only the latest: a wine that sold out and left the feed still sold.
  */
  const everSeen = await client<{ outletCode: string; ourCode: string | null; regime: string | null; productName: string | null }[]>`
    SELECT DISTINCT ON (1)
           UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) AS "outletCode",
           our_code AS "ourCode", regime, product_name AS "productName"
    FROM cons_snapshots
    WHERE outlet_id = ${outlet.id}
      AND taken_at >= NOW() - (${days + 30} * INTERVAL '1 day')
    ORDER BY 1, taken_at DESC
  `;
  const codes = new Set(
    everSeen.filter((row) => isOpenCellar(row.ourCode, row.regime)).map((row) => row.outletCode),
  );
  const names = new Set(
    everSeen
      .filter((row) => codes.has(row.outletCode) && row.productName)
      .map((row) => squash(row.productName ?? '')),
  );
  const isOurs = (name: string) => names.has(squash(name));

  const sales = await getDailyOutletSales(outlet.id, days);
  const currency = sales.currency;

  const priceOf = new Map<string, number>();

  for (const wine of sales.stockWines) {
    if (codes.has(wine.outletCode) && wine.value !== null && wine.held > 0) {
      priceOf.set(wine.outletCode, wine.value / wine.held);
    }
  }

  const out = sales.days.map((day) => {
    const lines = day.lines
      .filter((line) => codes.has(line.outletCode))
      .map((line) => {
        if (line.value !== null && line.currency === currency && !priceOf.has(line.outletCode)) {
          priceOf.set(line.outletCode, line.value / line.sold);
        }

        return {
          cdCode: line.outletCode,
          name: line.productName,
          sold: line.sold,
          heldAfter: line.heldAfter,
          value: line.currency === currency ? line.value : null,
        };
      });

    return {
      salesDate: day.salesDate,
      openedAt: day.openedAt,
      closedAt: day.closedAt,
      spanHours: day.spanHours,
      bottles: lines.reduce((sum, line) => sum + line.sold, 0),
      value: lines.reduce((sum, line) => sum + (line.value ?? 0), 0),
      unvalued: lines.filter((line) => line.value === null).reduce((sum, line) => sum + line.sold, 0),
      lines,
      restocks: day.restocks.filter((row) => isOurs(row.productName)),
      withdrawals: day.withdrawals
        .filter((row) => isOurs(row.productName))
        .map(({ productName, bottles }) => ({ productName, bottles })),
      dropped: day.dropped
        .filter((row) => isOurs(row.productName))
        .map(({ productName, bottles }) => ({ productName, bottles })),
      resumed: day.resumed.wines > 0 ? day.resumed : null,
    };
  });

  const latestOurs = latest.filter((row) => codes.has(row.outletCode));

  return {
    currency,
    latestSnapshotAt: sales.latestSnapshotAt,
    days: out,
    /** The last stored count per wine, for today's provisional movement */
    latest: latestOurs.map((row) => ({
      cdCode: row.outletCode,
      name: row.productName,
      held: row.held,
      sold30: row.sold30,
      price: priceOf.get(row.outletCode) ?? null,
    })),
    /** City Drinks' own 30-day figure for these wines, as a check on the days */
    feed30: latestOurs.reduce((sum, row) => sum + (row.sold30 ?? 0), 0),
  };
};

export default getOpenCellarDailySales;
