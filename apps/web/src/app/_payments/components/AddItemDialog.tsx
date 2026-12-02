'use client';

import { useState } from 'react';

import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogBody from '@/app/_ui/components/Dialog/DialogBody';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogFooter from '@/app/_ui/components/Dialog/DialogFooter';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';

import usePaymentMutations from '../hooks/usePaymentMutations';
import { IN_STATUSES, OUT_STATUSES } from '../types/Board';
import statusLabel from '../utils/statusLabel';
import statusTone from '../utils/statusTone';

const CURRENCIES = ['USD', 'AED', 'GBP', 'EUR'];

const input = 'h-11 w-full rounded-lg border border-border-primary bg-surface-primary px-3 text-sm font-normal';

/**
 * Add money owed that Zoho holds no invoice or bill for
 *
 * A refund of a duplicate payment, a supplier statement not yet entered. It
 * stays on the screen until someone marks it settled.
 */
const AddItemDialog = ({ onClose }: { onClose: () => void }) => {
  const { addItem } = usePaymentMutations();
  const [direction, setDirection] = useState<'in' | 'out'>('out');
  const [counterparty, setCounterparty] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [dueOn, setDueOn] = useState('');
  const [status, setStatus] = useState<string | null>('waiting_kevin');
  const [note, setNote] = useState('');

  const parsed = Number(amount.replace(/,/g, ''));
  const valid = counterparty.trim() && parsed > 0 && note.trim();
  const choices: readonly string[] = direction === 'in' ? IN_STATUSES : OUT_STATUSES;

  const pickDirection = (d: 'in' | 'out') => {
    setDirection(d);
    setStatus(d === 'in' ? 'requested' : 'waiting_kevin');
  };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add item</DialogTitle>
          <p className="text-sm text-text-muted">
            For money owed that Zoho does not hold as an invoice or bill, such as a refund or a supplier statement.
          </p>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <div className="flex gap-2">
            {(['in', 'out'] as const).map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={direction === d}
                onClick={() => pickDirection(d)}
                className={`h-10 flex-1 rounded-full text-sm font-medium ${
                  direction === d ? 'bg-text-primary text-surface-primary' : 'bg-surface-muted text-text-muted'
                }`}
              >
                {d === 'in' ? 'Money in' : 'Money out'}
              </button>
            ))}
          </div>
          <label className="block space-y-1.5 text-sm font-medium text-text-primary">
            <span>Counterparty</span>
            <input value={counterparty} maxLength={200} onChange={(e) => setCounterparty(e.target.value)} placeholder="e.g. Cru Wine" className={input} />
          </label>
          <label className="block space-y-1.5 text-sm font-medium text-text-primary">
            <span>Reference</span>
            <input value={reference} maxLength={200} onChange={(e) => setReference(e.target.value)} placeholder="e.g. Refund of duplicate payment, INV-000374" className={input} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5 text-sm font-medium text-text-primary">
              <span>Amount</span>
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" className={input} />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-text-primary">
              <span>Currency</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={input}>
                {CURRENCIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="block space-y-1.5 text-sm font-medium text-text-primary">
            <span>Due date (optional)</span>
            <input type="date" value={dueOn} onChange={(e) => setDueOn(e.target.value)} className={input} />
          </label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-text-primary">Status</legend>
            <div className="flex flex-wrap gap-2">
              {choices.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={status === s}
                  onClick={() => setStatus(status === s ? null : s)}
                  className={`min-h-9 rounded-full px-3 text-xs font-medium ring-1 ring-inset ${statusTone(s)} ${
                    status === s ? 'outline outline-2 outline-offset-1 outline-text-primary' : 'opacity-70 hover:opacity-100'
                  }`}
                >
                  {statusLabel(s)}
                </button>
              ))}
            </div>
          </fieldset>
          <label className="block space-y-1.5 text-sm font-medium text-text-primary">
            <span>Note (required)</span>
            <textarea
              value={note}
              rows={2}
              maxLength={2000}
              onChange={(e) => setNote(e.target.value)}
              className="w-full rounded-lg border border-border-primary bg-surface-primary px-3 py-2 text-sm font-normal"
            />
          </label>
        </DialogBody>
        <DialogFooter>
          <div className="flex w-full justify-end gap-2">
            <button type="button" onClick={onClose} className="h-10 rounded-lg border border-border-muted bg-surface-primary px-4 text-sm font-medium text-text-primary shadow-sm">
              Cancel
            </button>
            <button
              type="button"
              disabled={!valid || addItem.isPending}
              onClick={() =>
                addItem.mutate(
                  {
                    direction,
                    counterparty: counterparty.trim(),
                    reference: reference.trim() || null,
                    amount: parsed,
                    currency,
                    dueOn: dueOn || null,
                    status,
                    note: note.trim(),
                  },
                  { onSuccess: onClose },
                )
              }
              className="h-10 rounded-lg border border-text-primary bg-text-primary px-4 text-sm font-medium text-surface-primary disabled:opacity-40"
            >
              Add
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default AddItemDialog;
