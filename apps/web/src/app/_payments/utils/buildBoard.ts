import readConsignmentSubject from '@/app/_triangulation/utils/readConsignmentSubject';

import customerRule from './customerRule';
import cyclePeriod from './cyclePeriod';
import daysBetween from './daysBetween';
import shortDay from './shortDay';
import sumByCurrency from './sumByCurrency';
import type {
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

type Base = 'overdue' | 'not_yet_due' | 'awaiting_delivery' | 'to_pay' | 'consignment' | 'old';

/** Overdue by more than this and a row is old: shown apart, out of the totals */
const OLD_DAYS = 180;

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

const SECTION_ORDER: Record<PaymentSection, number> = { action: 0, chasing: 1, hold: 2, notdue: 3, old: 4, consignment: 5 };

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
 * Two kinds of row sit apart and are left out of the tile totals:
 *
 * - **Consignment**, either way: due only when the wine sells, never chased.
 *   Known from the subject, terms, a reference saying so, the Distribution
 *   module's own reading of the invoice, or a person marking it.
 * - **Old**: overdue by more than six months, or parked by a person. These
 *   are almost always Zoho entries to clear, and they drowned the real totals.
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
  const oldBefore = new Date(Date.parse(`${today}T00:00:00Z`) - OLD_DAYS * 86400000).toISOString().slice(0, 10);
  const aged = (due: string, ok: Base): Base => (due < oldBefore ? 'old' : due <= today ? 'overdue' : ok);

  const add = (seed: Omit<Draft, 'lines'>, line: GroupLine) => {
    const draft = drafts.get(seed.key) ?? { ...seed, lines: [] };
    draft.lines.push(line);
    drafts.set(seed.key, draft);
  };

  for (const r of receivables) {
    const pco = r.pco ? { number: r.pco.number, status: r.pco.status } : null;
    const seed = { kind: 'invoice' as const, side: 'in' as const, name: r.customerName, currency: r.currency, reference: null };

    if (!r.pco && (r.consignment || readConsignmentSubject(r.subject, r.paymentTerms).isConsignment)) {
      add(
        { ...seed, key: `in:${r.customerName}:${r.currency}:consignment`, base: 'consignment', rule: null, period: null },
        { refId: r.refId, number: r.number, date: r.invoiceDate, dueOn: null, amount: r.balance, pco },
      );
      continue;
    }

    const rule = customerRule(r.customerName);

    if (rule === 'cycle') {
      const p = cyclePeriod(r.invoiceDate);
      add(
        { ...seed, key: `in:${r.customerName}:${r.currency}:period:${p.start}`, base: aged(p.due, 'not_yet_due'), rule, period: { start: p.start, end: p.end } },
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
    const base = aged(due, 'not_yet_due');
    add(
      { ...seed, key: `in:${r.customerName}:${r.currency}:${base}`, base, rule: r.pco ? rule : null, period: null },
      { refId: r.refId, number: r.number, date: r.invoiceDate, dueOn: due, amount: r.balance, pco },
    );
  }

  for (const b of payables) {
    const due = b.dueDate || b.billDate;
    const base = b.consignment ? 'consignment' : aged(due, 'to_pay');
    add(
      { key: `out:${b.vendorName}:${b.currency}:${base}`, kind: 'bill', side: 'out', name: b.vendorName, currency: b.currency, base, rule: null, period: null, reference: null },
      { refId: b.refId, number: b.number, date: b.billDate, dueOn: due, amount: b.balance, pco: null },
    );
  }

  for (const m of manual) {
    const base = m.dueOn ? aged(m.dueOn, m.direction === 'out' ? 'to_pay' : 'not_yet_due') : m.direction === 'out' ? 'to_pay' : 'not_yet_due';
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
    if (d.base === 'consignment' || status === 'consignment') section = 'consignment';
    else if (d.base === 'old' || status === 'parked') section = 'old';
    else if (d.base === 'awaiting_delivery' || status === 'on_hold' || status === 'disputed') section = 'hold';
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
      overdue: d.side === 'in' && d.base === 'overdue' && section !== 'consignment' && section !== 'old',
      dueOn,
      overdueDays: (d.base === 'overdue' || d.base === 'old') && dueOn ? daysBetween(dueOn, today) : null,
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
    if (a.section === 'old') return (b.overdueDays ?? 0) - (a.overdueDays ?? 0);
    if (a.section === 'consignment') return b.amount - a.amount;
    if (a.section === 'chasing') return (a.nextChaseOn ?? '').localeCompare(b.nextChaseOn ?? '');
    return (a.dueOn ?? '9999').localeCompare(b.dueOn ?? '9999') || a.name.localeCompare(b.name);
  });

  const live = groups.filter((g) => g.section !== 'consignment' && g.section !== 'old');
  const apart = (section: PaymentSection, side: 'in' | 'out') => {
    const rows = groups.filter((g) => g.section === section && g.side === side);
    return { totals: sumByCurrency(rows), count: rows.reduce((n, g) => n + g.lines.length, 0) };
  };
  const ins = live.filter((g) => g.side === 'in');
  const outs = live.filter((g) => g.side === 'out');

  return {
    groups,
    consignment: { in: apart('consignment', 'in'), out: apart('consignment', 'out') },
    old: { in: apart('old', 'in'), out: apart('old', 'out') },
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
