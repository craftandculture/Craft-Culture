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
import type { PaymentGroup } from '../types/Board';
import addWorkingDays from '../utils/addWorkingDays';
import formatMoney from '../utils/formatMoney';
import statusLabel from '../utils/statusLabel';
import statusTone from '../utils/statusTone';

export interface LogActionDialogProps {
  group: PaymentGroup;
  today: string;
  /** 'chase' books a next date by default; 'note' only adds a note */
  mode: 'chase' | 'note';
  onClose: () => void;
}

/**
 * Log a chase, update a bill, or add a note to a row
 *
 * The status, note and next chase date are written against every invoice or
 * bill in the row. A next chase date in the future moves the row from Needs
 * action to Chasing until that day.
 */
const LogActionDialog = ({ group, today, mode, onClose }: LogActionDialogProps) => {
  const { logAction } = usePaymentMutations();
  const choices: readonly string[] = group.side === 'in' ? IN_STATUSES : OUT_STATUSES;
  const current = choices.includes(group.status) ? group.status : null;

  const [status, setStatus] = useState<string | null>(
    mode === 'note' ? current : (current ?? (group.side === 'in' ? 'requested' : 'waiting_kevin')),
  );
  const [note, setNote] = useState('');
  const [nextChaseOn, setNextChaseOn] = useState(mode === 'note' ? (group.nextChaseOn ?? '') : addWorkingDays(today, 3));
  const [waitingOn, setWaitingOn] = useState(group.waitingOn ?? '');

  const title = mode === 'note' ? 'Add note' : group.side === 'in' ? 'Log chase' : 'Update';
  const save = () =>
    logAction.mutate(
      {
        kind: group.kind,
        refIds: group.lines.map((l) => l.refId),
        status,
        note: note.trim(),
        nextChaseOn: nextChaseOn || null,
        waitingOn: waitingOn.trim() || null,
      },
      { onSuccess: onClose },
    );

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {title} · {group.name}
          </DialogTitle>
          <p className="text-sm tabular-nums text-text-muted">
            {group.label} · {formatMoney(group.currency, group.amount)}
          </p>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-text-primary">Status</legend>
            <div className="flex flex-wrap gap-2">
              {choices.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={status === s}
                  onClick={() => setStatus(status === s ? null : s)}
                  className={`min-h-9 rounded-full px-3 text-xs font-medium ring-1 ring-inset transition ${statusTone(s)} ${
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
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder={group.side === 'in' ? 'e.g. Email to Nayana, payment promised Friday' : 'e.g. Confirm if already paid'}
              className="w-full rounded-lg border border-border-primary bg-surface-primary px-3 py-2 text-sm font-normal"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5 text-sm font-medium text-text-primary">
              <span>Next chase</span>
              <input
                type="date"
                value={nextChaseOn}
                min={today}
                onChange={(e) => setNextChaseOn(e.target.value)}
                className="h-11 w-full rounded-lg border border-border-primary bg-surface-primary px-3 text-sm font-normal"
              />
            </label>
            <label className="block space-y-1.5 text-sm font-medium text-text-primary">
              <span>Waiting on</span>
              <input
                value={waitingOn}
                maxLength={200}
                onChange={(e) => setWaitingOn(e.target.value)}
                placeholder="e.g. Kevin, client cheque"
                className="h-11 w-full rounded-lg border border-border-primary bg-surface-primary px-3 text-sm font-normal"
              />
            </label>
          </div>
        </DialogBody>
        <DialogFooter>
          <div className="flex w-full justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-lg border border-border-muted bg-surface-primary px-4 text-sm font-medium text-text-primary shadow-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!note.trim() || logAction.isPending}
              onClick={save}
              className="h-10 rounded-lg border border-text-primary bg-text-primary px-4 text-sm font-medium text-surface-primary disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default LogActionDialog;
