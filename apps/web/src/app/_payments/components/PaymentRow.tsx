'use client';

import { IconChevronRight } from '@tabler/icons-react';
import { useState } from 'react';

import MakeJobButton from '@/app/_teamTasks/components/MakeJobButton';

import StatusPill from './StatusPill';
import usePaymentMutations from '../hooks/usePaymentMutations';
import type { PaymentGroup } from '../types/Board';
import formatMoney from '../utils/formatMoney';
import shortDay from '../utils/shortDay';
import statusLabel from '../utils/statusLabel';
import whenText from '../utils/whenText';

export interface PaymentRowProps {
  group: PaymentGroup;
  today: string;
  /** True in Needs action: the row's button is the primary, near-black one */
  primary: boolean;
  onAction: (group: PaymentGroup, mode: 'chase' | 'note') => void;
}

/**
 * One row on the Payments board: who, what, how much, where it stands
 *
 * Press the name to open the invoices, the linked PCO, and the notes. A
 * manual item settles in two presses, so it cannot be cleared by accident.
 */
const PaymentRow = ({ group, today, primary, onAction }: PaymentRowProps) => {
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const { settleItem } = usePaymentMutations();
  const last = group.notes[0];

  const buttonClass = `h-10 whitespace-nowrap rounded-lg px-3.5 text-sm font-medium ${
    primary
      ? 'border border-text-primary bg-text-primary text-surface-primary'
      : 'border border-border-muted bg-surface-primary text-text-primary shadow-sm'
  }`;

  return (
    <div className={`border-t border-border-muted first:border-t-0 ${open ? 'bg-surface-secondary/50' : ''}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-11 min-w-0 flex-[1_1_280px] items-start gap-2.5 text-left"
        >
          <IconChevronRight size={16} className={`mt-0.5 shrink-0 text-text-muted transition-transform ${open ? 'rotate-90' : ''}`} />
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-text-primary">
              {group.name} <span className="font-normal text-text-muted">· {group.label}</span>
            </span>
            <span className="block truncate text-xs text-text-muted">
              {last ? `${shortDay(last.at)}${last.byName ? ` · ${last.byName}` : ''} · ${last.body}` : 'No notes yet'}
            </span>
          </span>
        </button>
        <div className="ml-auto flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="whitespace-nowrap text-sm font-semibold tabular-nums text-text-primary">
            {formatMoney(group.currency, group.amount)}
          </span>
          <StatusPill status={group.status} />
          <span className="min-w-28 whitespace-nowrap text-xs text-text-muted">{whenText(group, today)}</span>
          {group.kind === 'manual' ? (
            <button
              type="button"
              disabled={settleItem.isPending}
              onClick={() => {
                if (!confirming) return setConfirming(true);
                const id = group.lines[0]?.refId;
                if (id) settleItem.mutate({ id });
              }}
              onBlur={() => setConfirming(false)}
              className={buttonClass}
            >
              {confirming ? 'Confirm settled' : 'Mark settled'}
            </button>
          ) : (
            <button type="button" onClick={() => onAction(group, 'chase')} className={buttonClass}>
              {group.side === 'in' ? 'Log chase' : 'Update'}
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="grid gap-5 px-4 pb-4 pl-11 md:grid-cols-2">
          <div className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">
              {group.kind === 'bill' ? 'Bills' : group.kind === 'manual' ? 'Item' : 'Invoices'}
            </h3>
            <ul className="space-y-1.5 text-sm">
              {group.lines.map((l) => (
                <li key={l.refId} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="font-medium text-text-primary">{l.number}</span>
                  {l.date && <span className="text-xs text-text-muted">{shortDay(l.date)}</span>}
                  {l.dueOn && <span className="text-xs text-text-muted">due {shortDay(l.dueOn)}</span>}
                  {l.pco && <StatusPill status={l.pco.status === 'delivered' ? 'confirmed' : 'on_hold'} label={`${l.pco.number} · ${l.pco.status.replace(/_/g, ' ')}`} />}
                  <span className="ml-auto tabular-nums text-text-primary">{formatMoney(group.currency, l.amount)}</span>
                </li>
              ))}
            </ul>
            {group.rule && <p className="text-xs text-text-muted">{group.rule}</p>}
            {group.waitingOn && <p className="text-xs text-text-muted">Waiting on: {group.waitingOn}</p>}
          </div>
          <div className="space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Notes</h3>
            {group.notes.length ? (
              <ul className="space-y-2 text-sm">
                {group.notes.slice(0, 12).map((n) => (
                  <li key={n.id} className="flex gap-3">
                    <span className="w-16 shrink-0 text-xs text-text-muted">{shortDay(n.at)}</span>
                    <span className="min-w-0 text-text-primary">
                      {n.body}
                      <span className="block text-xs text-text-muted">
                        {n.byName ?? 'Someone'}
                        {n.status ? ` · ${statusLabel(n.status)}` : ''}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-text-muted">No notes yet.</p>
            )}
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => onAction(group, 'note')}
                className="h-9 rounded-lg border border-border-muted bg-surface-primary px-3 text-sm font-medium text-text-primary shadow-sm"
              >
                Add note
              </button>
              <MakeJobButton
                linkUrl={`/platform/admin/payments?row=${encodeURIComponent(group.key)}`}
                linkLabel={`Payments · ${group.name}`.slice(0, 80)}
                title={`${group.side === 'in' ? 'Chase' : 'Pay'} ${group.name} · ${formatMoney(group.currency, group.amount)}`}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PaymentRow;
