import readConsignmentSubject from '@/app/_triangulation/utils/readConsignmentSubject';

import customerRule from './customerRule';
import cyclePeriod from './cyclePeriod';
import daysBetween from './daysBetween';
import shortDay from './shortDay';
import sumByCurrency from './sumByCurrency';
import type {
  ConsignmentMonth,
  Followup,
  GroupLine,
  ManualLine,
  PayableLine,
  PaymentGroup,
  PaymentKind,
  PaymentNote,
  PaymentSection,
  PaymentStatus,
  ReceivableLine,
} from '../types/Board';

type Base = 'overdue' | 'not_yet_due' | 'awaiting_delivery' | 'to_pay';

interface Draft {
  key: string;
  kind: PaymentKind;
  side: 'in' | 'out';
  name: string;
  currency: string;
  base: Base;
  rule: 'cycle' | 'on_delivery' | 'manual' | null;
  period: { start: string; end: string } | null;
  reference: string | null;
  lines: GroupLine[];
}

const RULE_TEXT = {
  cycle: 'Billed 21st to 20th · cheque due by the 25th',
  on_delivery: 'PCO invoices fall due on delivery',
  manual: 'Added by hand, not in Zoho',
};

const SECTION_ORDER: Record<PaymentSection, number> = { action: 0, chasing: 1, hold: 2, notdue: 3 };

/**
 * Turn unpaid invoices, bills and manual items into the Payments board
 *
 * Pure, so the rules can be tested against known figures. Routine states are
 * worked out here (overdue, not yet due, waiting for delivery, consignment);
 * what the team has said — a status, a next chase date — comes from the
 * follow-ups and decides which section a row sits in:
 *
 * - **On hold**: waiting for delivery, or marked on hold / disputed
 * - **Needs action**: waiting for Kevin or approval, a chase date reached, or
 *   overdue with nothing booked
 * - **Chasing**: a next chase date still to come
 * - **Not yet due**: everything else
 *
 * Consignment invoices are kept out of the rows altogether: they are due only
 * when sold and are never chased.
 *
 * @example
 *   const board = buildBoard({ receivables, payables, manual, followups, notes, today: '2026-12-01' });
 *
 * @param input - The unpaid lines, follow-ups, notes and today's Dubai date
 * @returns The rows, the consignment summary and the tile totals
 */
const buildBoard = ({
  receivables,
  payables,
  manual,
  followups,
  notes,
  today,
}: {
  receivables: ReceivableLine[];
  payables: PayableLine[];
  manual: ManualLine[];
  followups: Followup[];
  notes: PaymentNote[];
  today: string;
}) => {
  const drafts = new Map<string, Draft>();
  const consignment: ReceivableLine[] = [];

  const add = (seed: Omit<Draft, 'lines'>, line: GroupLine) => {
    const draft = drafts.get(seed.key) ?? { ...seed, lines: [] };
    draft.lines.push(line);
    drafts.set(seed.key, draft);
  };

  for (const r of receivables) {
    if (readConsignmentSubject(r.subject, r.paymentTerms).isConsignment) {
      consignment.push(r);
      continue;
    }

    const rule = customerRule(r.customerName);
    const pco = r.pco ? { number: r.pco.number, status: r.pco.status } : null;
    const seed = { kind: 'invoice' as const, side: 'in' as const, name: r.customerName, currency: r.currency, reference: null };

    if (rule === 'cycle') {
      const p = cyclePeriod(r.invoiceDate);
      add(
        { ...seed, key: `in:${r.customerName}:${r.currency}:period:${p.start}`, base: p.due <= today ? 'overdue' : 'not_yet_due', rule, period: { start: p.start, end: p.end } },
        { refId: r.refId, number: r.number, date: r.invoiceDate, dueOn: p.due, amount: r.balance, pco },
      );
      continue;
    }

    const delivered = !!r.pco && (r.pco.status === 'delivered' || !!r.pco.deliveredAt);
    if (rule === 'on_delivery' && r.pco && !delivered) {
      add(
        { ...seed, key: `in:${r.customerName}:${r.currency}:delivery`, base: 'awaiting_delivery', rule, period: null },
        { refId: r.refId, number: r.number, date: r.invoiceDate, dueOn: null, amount: r.balance, pco },
      );
      continue;
    }

    const due = (rule === 'on_delivery' && r.pco?.deliveredAt?.slice(0, 10)) || r.dueDate || r.invoiceDate;
    const base: Base = due <= today ? 'overdue' : 'not_yet_due';
    add(
      { ...seed, key: `in:${r.customerName}:${r.currency}:${base}`, base, rule: r.pco ? rule : null, period: null },
      { refId: r.refId, number: r.number, date: r.invoiceDate, dueOn: due, amount: r.balance, pco },
    );
  }

  for (const b of payables) {
    const due = b.dueDate || b.billDate;
    const base: Base = due <= today ? 'overdue' : 'to_pay';
    add(
      { key: `out:${b.vendorName}:${b.currency}:${base}`, kind: 'bill', side: 'out', name: b.vendorName, currency: b.currency, base, rule: null, period: null, reference: null },
      { refId: b.refId, number: b.number, date: b.billDate, dueOn: due, amount: b.balance, pco: null },
    );
  }

  for (const m of manual) {
    const base: Base = m.dueOn && m.dueOn <= today ? 'overdue' : m.direction === 'out' ? 'to_pay' : 'not_yet_due';
    add(
      { key: `manual:${m.refId}`, kind: 'manual', side: m.direction, name: m.counterparty, currency: m.currency, base, rule: 'manual', period: null, reference: m.reference },
      { refId: m.refId, number: m.reference ?? 'Added by hand', date: null, dueOn: m.dueOn, amount: m.amount, pco: null },
    );
  }

  const followupByRef = new Map(followups.map((f) => [`${f.kind}:${f.refId}`, f]));

  const groups = [...drafts.values()].map((d): PaymentGroup => {
    const refIds = new Set(d.lines.map((l) => l.refId));
    const latest = d.lines
      .map((l) => followupByRef.get(`${d.kind}:${l.refId}`))
      .filter((f): f is Followup => !!f)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];

    const status = (latest?.status as PaymentStatus | null | undefined) ?? d.base;
    const next = latest?.nextChaseOn ?? null;

    let section: PaymentSection;
    if (d.base === 'awaiting_delivery' || status === 'on_hold' || status === 'disputed') section = 'hold';
    else if (d.side === 'out' && (status === 'waiting_kevin' || status === 'waiting_approval')) section = 'action';
    else if (next) section = next > today ? 'chasing' : 'action';
    else if (d.base === 'overdue') section = 'action';
    else section = 'notdue';

    const dues = d.lines.map((l) => l.dueOn).filter((x): x is string => !!x).sort();
    const dueOn = dues[0] ?? null;
    const noun = d.kind === 'bill' ? 'bills' : 'invoices';
    const n = d.lines.length;
    const label = d.period
      ? `Period ${shortDay(d.period.start)} – ${shortDay(d.period.end)} · ${n} ${n === 1 ? 'invoice' : 'invoices'}`
      : d.kind === 'manual'
        ? (d.reference ?? 'Added by hand')
        : n === 1
          ? (d.lines[0]?.number ?? '')
          : `${n} ${noun}`;

    return {
      key: d.key,
      kind: d.kind,
      side: d.side,
      name: d.name,
      label,
      rule: d.rule ? RULE_TEXT[d.rule] : null,
      currency: d.currency,
      amount: Math.round(d.lines.reduce((s, l) => s + l.amount, 0) * 100) / 100,
      section,
      status,
      overdue: d.side === 'in' && d.base === 'overdue',
      dueOn,
      overdueDays: d.base === 'overdue' && dueOn ? daysBetween(dueOn, today) : null,
      nextChaseOn: next,
      waitingOn: latest?.waitingOn ?? null,
      lines: [...d.lines].sort((a, b) => (a.dueOn ?? '').localeCompare(b.dueOn ?? '') || a.number.localeCompare(b.number)),
      notes: notes
        .filter((note) => note.kind === d.kind && note.refIds.some((id) => refIds.has(id)))
        .sort((a, b) => b.at.localeCompare(a.at)),
    };
  });

  groups.sort((a, b) => {
    if (a.section !== b.section) return SECTION_ORDER[a.section] - SECTION_ORDER[b.section];
    if (a.section === 'action') return (b.overdueDays ?? -1) - (a.overdueDays ?? -1) || a.name.localeCompare(b.name);
    if (a.section === 'chasing') return (a.nextChaseOn ?? '').localeCompare(b.nextChaseOn ?? '');
    return (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.name.localeCompare(b.name);
  });

  const months = new Map<string, ReceivableLine[]>();
  for (const r of consignment) {
    const month = r.invoiceDate.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), r]);
  }

  const asMoney = (lines: { currency: string; balance: number }[]) =>
    sumByCurrency(lines.map((l) => ({ currency: l.currency, amount: l.balance })));
  const ins = groups.filter((g) => g.side === 'in');
  const outs = groups.filter((g) => g.side === 'out');

  return {
    groups,
    consignment: {
      count: consignment.length,
      totals: asMoney(consignment),
      months: [...months.entries()]
        .sort(([a], [b]) => b.localeCompare(a))
        .map(([month, lines]): ConsignmentMonth => ({ month, count: lines.length, totals: asMoney(lines) })),
    },
    tiles: {
      moneyIn: { totals: sumByCurrency(ins), groups: ins.length, parties: new Set(ins.map((g) => g.name)).size },
      overdue: {
        totals: sumByCurrency(ins.filter((g) => g.overdue)),
        parties: new Set(ins.filter((g) => g.overdue).map((g) => g.name)).size,
      },
      moneyOut: {
        totals: sumByCurrency(outs),
        items: outs.length,
        waitingKevin: outs.filter((g) => g.status === 'waiting_kevin').length,
      },
    },
  };
};

export default buildBoard;
