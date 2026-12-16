import winelabsFetch from '@/lib/winelabs/winelabsFetch';

type Row = Record<string, unknown>;

export interface InBondVenue {
  source: string;
  country: string | null;
  bidUsd: number | null;
  askUsd: number | null;
  lastUsd: number | null;
  lastTradedAt: string | null;
  orders: number;
}

const rowsOf = (body: unknown) => {
  const results = body && typeof body === 'object' ? (body as Row).results : null;
  return Array.isArray(results) ? results.filter((row): row is Row => Boolean(row) && typeof row === 'object') : [];
};

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Where an order or trade sits, as far as the row says */
const countryOf = (row: Row) =>
  String(row.country_code ?? row.country ?? row.location_country ?? row.location ?? row.warehouse_country ?? '') ||
  null;

/**
 * Ask Wine Labs for one wine's in-bond order book and trades, split by venue
 *
 * Two exchange calls, about 30 credits. Returns the best bid, best ask and
 * last trade for each venue and country, plus the fields a row carried so a
 * venue's location can be read even if Wine Labs names it differently.
 *
 * @example
 *   await fetchInBondByVenue({ lwin7: '1082542', vintage: '2009', format: '1500' });
 *
 * @param code - The wine's LWIN7, vintage and bottle size in ml
 * @returns The venues and the sample row's field names
 */
const fetchInBondByVenue = async (code: { lwin7: string; vintage: string; format: string }) => {
  const query = { lwin: code.lwin7, vintage: code.vintage, duty_code: 'IB', currency: 'USD', format: code.format };
  const [orderbook, trades] = await Promise.all([
    winelabsFetch('exchange/orderbook', { ...query, limit: 100 }),
    winelabsFetch('exchange/trades', { ...query, limit: 50, sort_by: 'traded_at', sort_direction: 'desc' }),
  ]);

  const ours = (row: Row) =>
    String(row.vintage ?? '') === code.vintage &&
    Number(row.format ?? 750) === Number(code.format) &&
    String(row.duty_code ?? 'IB') === 'IB' &&
    num(row.adjusted_price) !== null;

  const venues = new Map<string, InBondVenue>();
  const entry = (row: Row) => {
    const source = String(row.source ?? 'unknown');
    const country = countryOf(row);
    const key = `${source}|${country ?? ''}`;
    const found = venues.get(key) ?? { source, country, bidUsd: null, askUsd: null, lastUsd: null, lastTradedAt: null, orders: 0 };
    venues.set(key, found);
    return found;
  };

  for (const row of rowsOf(orderbook).filter(ours)) {
    const venue = entry(row);
    const price = num(row.adjusted_price)!;
    venue.orders += 1;
    if (row.bid_ask === 'BID') venue.bidUsd = Math.max(venue.bidUsd ?? 0, price);
    if (row.bid_ask === 'ASK') venue.askUsd = Math.min(venue.askUsd ?? Infinity, price);
  }
  for (const row of rowsOf(trades).filter(ours)) {
    const venue = entry(row);
    const at = String(row.traded_at ?? '');
    if (!venue.lastTradedAt || at > venue.lastTradedAt) {
      venue.lastTradedAt = at || null;
      venue.lastUsd = num(row.adjusted_price);
    }
  }

  const sample = rowsOf(orderbook)[0] ?? rowsOf(trades)[0];
  return { venues: [...venues.values()], fields: sample ? Object.keys(sample) : [] };
};

export default fetchInBondByVenue;
