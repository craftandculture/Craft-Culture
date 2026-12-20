'use client';

import { useState } from 'react';

import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogBody from '@/app/_ui/components/Dialog/DialogBody';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogFooter from '@/app/_ui/components/Dialog/DialogFooter';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';

export interface ReasonDialogProps {
  title: string;
  /** What is being decided, shown above the box */
  detail?: string;
  label: string;
  placeholder?: string;
  confirmLabel: string;
  isBusy?: boolean;
  onConfirm: (reason: string) => void;
  onClose: () => void;
}

/**
 * Ask for a short typed reason before going ahead
 *
 * Used where a decision should be on record: publishing a line under cost,
 * marking a quote lost.
 */
const ReasonDialog = ({
  title,
  detail,
  label,
  placeholder,
  confirmLabel,
  isBusy,
  onConfirm,
  onClose,
}: ReasonDialogProps) => {
  const [reason, setReason] = useState('');
  const ready = reason.trim().length >= 3;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {detail ? <p className="text-sm text-text-muted">{detail}</p> : null}
        </DialogHeader>
        <DialogBody>
          <label className="block space-y-1.5 text-sm font-medium text-text-primary">
            <span>{label}</span>
            <textarea
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              rows={3}
              maxLength={1000}
              placeholder={placeholder}
              className="w-full rounded-lg border border-border-primary bg-surface-primary px-3 py-2 text-sm font-normal"
            />
          </label>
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
              disabled={!ready || isBusy}
              onClick={() => onConfirm(reason.trim())}
              className="h-10 rounded-lg border border-text-primary bg-text-primary px-4 text-sm font-medium text-surface-primary disabled:opacity-40"
            >
              {confirmLabel}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default ReasonDialog;
