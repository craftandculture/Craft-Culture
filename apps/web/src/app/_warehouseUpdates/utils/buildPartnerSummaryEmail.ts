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
  /** The furthest the order got today: packed, sent, or arrived at the distributor */
  stage: 'packed' | 'sent' | 'arrived';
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
 * One row per order, at the furthest stage it reached today (packed, sent,
 * at the distributor): an order packed in the morning and dispatched in the
 * afternoon reads "Sent to the distributor" once, never twice. Delivered to
 * the client is not here: the distributor sets it and its own email says so. Wines are listed once across all the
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
  const sent = orders.filter((o) => o.stage === 'sent').length;
  const arrived = orders.filter((o) => o.stage === 'arrived').length;
  const bottles = orders.reduce((sum, o) => sum + o.bottles, 0);

  const parts = [
    packed && `${count(packed, 'order', 'orders')} packed`,
    sent && `${count(sent, 'order', 'orders')} sent to the distributor`,
    arrived && `${count(arrived, 'order', 'orders')} arrived at the distributor`,
  ].filter(Boolean) as string[];
  const summary = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : (parts[0] ?? '');

  const was = (n: number) => (n === 1 ? 'was' : 'were');
  const only = [packed, sent, arrived].filter(Boolean).length === 1;
  const headline = !only
    ? `${word(orders.length)} of your orders moved on today`
    : packed
      ? `${word(packed)} of your orders ${was(packed)} packed today`
      : sent
        ? `${word(sent)} of your orders ${was(sent)} sent today`
        : `${word(arrived)} of your orders reached the distributor today`;


  /*
    One short line per order, never wrapped: the stage is the mark on the
    left (its key is the tally at the foot), the box and bottles on the right.
  */
  const MARK = { packed: '✓', sent: '→', arrived: '◉' } as const;
  const shortBox = (box: string | null) => box?.replace(/\s*box$/i, '') ?? null;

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
    body: [
      `Here is what our warehouse team did with your orders today: ${summary}, ${count(bottles, 'bottle', 'bottles')} in all.`,
      packed ? 'Packed orders are boxed and labelled in our bonded warehouse, ready for the next dispatch.' : '',
      sent ? 'Sent orders have left our warehouse for the distributor.' : '',
      arrived ? 'Orders at the distributor have arrived there.' : '',
      sent || arrived ? 'The distributor arranges delivery with your client and confirms it to you.' : '',
      // The key to the marks, only when more than one kind is in the list
      only
        ? ''
        : `In the list below, ${[
            packed && `${MARK.packed} is packed`,
            sent && `${MARK.sent} is sent to the distributor`,
            arrived && `${MARK.arrived} is at the distributor`,
          ]
            .filter(Boolean)
            .join(', ')}.`,
    ]
      .filter(Boolean)
      .join(' '),
    ctaLabel: 'View your orders',
    ctaUrl: `${serverConfig.appUrl}/platform/private-orders`,
    // The orders sit in the template's progress list, above the wines: one line each
    steps: [
      ...shownOrders.map((o) => ({
        mark: MARK[o.stage],
        label: [o.orderNumber, o.client].filter(Boolean).join(' · '),
        when: [shortBox(o.box), `${o.bottles} btl`].filter(Boolean).join(' · '),
      })),
      ...(hiddenOrders > 0 ? [{ mark: '+', label: `${count(hiddenOrders, 'more order', 'more orders')}, listed on your orders page`, when: '' }] : []),
    ],
    // The day in numbers, at the foot
    rows: [
      ...(packed ? [{ label: `${MARK.packed} Packed`, value: count(packed, 'order', 'orders') }] : []),
      ...(sent ? [{ label: `${MARK.sent} Sent to the distributor`, value: count(sent, 'order', 'orders') }] : []),
      ...(arrived ? [{ label: `${MARK.arrived} At the distributor`, value: count(arrived, 'order', 'orders') }] : []),
      { label: 'Bottles', value: String(bottles) },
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
  });
};

export default buildPartnerSummaryEmail;
