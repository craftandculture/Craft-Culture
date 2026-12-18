import serverConfig from '@/server.config';

import warehouseEmailData from './warehouseEmailData';
import { PARTNER_SUMMARY_MAX_ORDERS, PARTNER_SUMMARY_MAX_WINES } from '../constants';

export interface PartnerSummaryOrder {
  orderId: string;
  orderNumber: string;
  client: string | null;
  /** "Collector box", "Discovery box", or null for an ordinary order */
  box: string | null;
  bottles: number;
  /** The furthest the order got today: packed, or sent to the distributor */
  stage: 'packed' | 'sent';
}

export interface PartnerSummaryWine {
  name: string;
  bottles: number;
  orders: number;
}

const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];
const word = (n: number) => WORDS[n] ?? String(n);
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The end-of-day email to a trade partner: its PCOs the warehouse packed or
 * sent to the distributor today
 *
 * One row per order, at the furthest stage it reached today: an order packed
 * in the morning and dispatched in the afternoon reads "Sent to the
 * distributor" once, never twice. Wines are listed once across all the
 * orders (boxes share most wines), the most bottles first. The distributor
 * is never named: partners never see counterparties. No prices.
 *
 * Sent with the orderUpdate template, so it needs no Loops upload.
 *
 * @param input.orders - Today's orders, one per PCO
 * @param input.wines - The wines across those orders
 * @param input.name - Who the greeting addresses
 * @param input.day - Today, as the email reads it ("Saturday 19 December")
 * @returns The template variables
 */
const buildPartnerSummaryEmail = ({
  orders,
  wines,
  name,
  day,
}: {
  orders: PartnerSummaryOrder[];
  wines: PartnerSummaryWine[];
  name: string;
  day: string;
}) => {
  const packed = orders.filter((o) => o.stage === 'packed').length;
  const sent = orders.length - packed;
  const bottles = orders.reduce((sum, o) => sum + o.bottles, 0);

  const parts = [packed && `${count(packed, 'order', 'orders')} packed`, sent && `${count(sent, 'order', 'orders')} sent to the distributor`].filter(Boolean) as string[];
  const summary = parts.join(' and ');

  const headline =
    sent === 0
      ? `${word(packed)} of your orders ${packed === 1 ? 'was' : 'were'} packed today`
      : packed === 0
        ? `${word(sent)} of your orders ${sent === 1 ? 'was' : 'were'} sent today`
        : `${word(orders.length)} of your orders moved on today`;

  const shownOrders = orders.slice(0, PARTNER_SUMMARY_MAX_ORDERS);
  const hiddenOrders = orders.length - shownOrders.length;
  const sortedWines = [...wines].sort((a, b) => b.bottles - a.bottles || a.name.localeCompare(b.name));
  const shownWines = sortedWines.slice(0, PARTNER_SUMMARY_MAX_WINES);
  const hiddenWines = sortedWines.slice(PARTNER_SUMMARY_MAX_WINES);
  const hiddenBottles = hiddenWines.reduce((sum, w) => sum + w.bottles, 0);
  const wineBottles = wines.reduce((sum, w) => sum + w.bottles, 0);

  return warehouseEmailData({
    subject: `Your orders in the warehouse today, ${day}`,
    preheader: `${summary.replace(/^./, (c) => c.toUpperCase())} today, ${count(bottles, 'bottle', 'bottles')}.`,
    label: day,
    eyebrow: 'Warehouse summary',
    headline,
    name,
    body: `Here is what our warehouse team did with your orders today: ${summary}, ${count(bottles, 'bottle', 'bottles')} in all. Packed orders are boxed and labelled in our bonded warehouse, ready for the next dispatch. Sent orders have left the warehouse for the distributor, who will arrange delivery with your client.`,
    ctaLabel: 'View your orders',
    ctaUrl: `${serverConfig.appUrl}/platform/private-orders`,
    rows: [
      ...shownOrders.map((o) => ({
        label: o.orderNumber,
        value: [o.stage === 'sent' ? 'Sent to the distributor' : 'Packed', o.client, o.box, count(o.bottles, 'bottle', 'bottles')]
          .filter(Boolean)
          .join(' · '),
      })),
      ...(hiddenOrders > 0 ? [{ label: 'And more', value: `${count(hiddenOrders, 'more order', 'more orders')}, listed on your orders page` }] : []),
    ],
    winesTitle: wines.length
      ? [{ title: `In these orders · ${count(wines.length, 'wine', 'wines')} · ${count(wineBottles, 'bottle', 'bottles')}` }]
      : [],
    wines: shownWines.map((w) => ({
      name: w.name,
      detail: w.orders === 1 ? 'In 1 order' : `In ${w.orders} orders`,
      quantity: count(w.bottles, 'bottle', 'bottles'),
    })),
    winesMore: hiddenWines.length
      ? [{ text: `And ${count(hiddenWines.length, 'more wine', 'more wines')}, ${count(hiddenBottles, 'bottle', 'bottles')}. Each order lists its wines in full.` }]
      : [],
    note: [{ title: 'When you hear from us', text: 'Once a day, at five in the afternoon, and only on days when your orders are packed or sent.' }],
  });
};

export default buildPartnerSummaryEmail;
