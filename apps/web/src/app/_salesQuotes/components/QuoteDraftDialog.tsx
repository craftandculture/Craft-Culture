'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogBody from '@/app/_ui/components/Dialog/DialogBody';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogFooter from '@/app/_ui/components/Dialog/DialogFooter';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';
import type { SalesQuoteAcceptance } from '@/database/schema';
import useTRPC from '@/lib/trpc/browser';

export interface QuoteDraftDialogProps {
  quoteId: string;
  quoteRef: string;
  /** The name the customer is matched on when none is picked */
  customerName: string;
  acceptance: SalesQuoteAcceptance;
  onDone: () => void;
  onClose: () => void;
}

/**
 * Check a client's acceptance, choose the Zoho customer, create the draft
 *
 * The customer is picked from Zoho's own list where the name on the quote is
 * not an exact match; left unpicked, it is matched by name as an LPO is.
 */
const QuoteDraftDialog = ({
  quoteId,
  quoteRef,
  customerName,
  acceptance,
  onDone,
  onClose,
}: QuoteDraftDialogProps) => {
  const api = useTRPC();
  const [term, setTerm] = useState(customerName);
  const [contactId, setContactId] = useState<string | null>(null);

  const customers = useQuery({
    ...api.lpo.admin.zohoCustomers.queryOptions({ term: term.trim() }),
    enabled: term.trim().length >= 2,
    staleTime: 60_000,
  });

  const create = useMutation({
    ...api.salesQuotes.admin.createZohoDraft.mutationOptions(),
    onSuccess: (result) => {
      toast.success(
        `Draft ${result.salesOrderNumber ?? ''} created in Zoho${result.held ? ' and its wine held' : ''}`,
      );
      onDone();
    },
    onError: (error) => toast.error(error.message),
  });

  const bottles = acceptance.lines.reduce((sum, line) => sum + line.bottles, 0);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Create Zoho draft · {quoteRef}</DialogTitle>
          <p className="text-sm text-text-muted">
            Accepted by {acceptance.acceptedBy} on {acceptance.acceptedAt.slice(0, 10)} ·{' '}
            {bottles} bottles · ${Math.round(acceptance.totalUsd).toLocaleString()}
          </p>
        </DialogHeader>
        <DialogBody className="space-y-4">
          <ul className="divide-y divide-border-muted rounded-lg border border-border-muted text-sm">
            {acceptance.lines.map((line) => (
              <li key={`${line.lwin18}-${line.bottles}`} className="flex justify-between gap-3 px-3 py-2">
                <span className="min-w-0 truncate">
                  {line.wine} {line.vintage}
                </span>
                <span className="shrink-0 tabular-nums text-text-muted">
                  {line.bottles} btl × ${line.busd.toFixed(2)}
                </span>
              </li>
            ))}
          </ul>
          {acceptance.note ? (
            <p className="text-sm text-text-muted">Client note: {acceptance.note}</p>
          ) : null}

          <label className="block space-y-1.5 text-sm font-medium text-text-primary">
            <span>Zoho customer</span>
            <input
              value={term}
              onChange={(event) => {
                setTerm(event.target.value);
                setContactId(null);
              }}
              className="h-11 w-full rounded-lg border border-border-primary bg-surface-primary px-3 text-sm font-normal"
            />
          </label>
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {(customers.data?.customers ?? []).slice(0, 12).map((customer) => (
              <button
                key={customer.contactId}
                type="button"
                aria-pressed={contactId === customer.contactId}
                onClick={() => setContactId(customer.contactId)}
                className={`block w-full rounded-md px-3 py-1.5 text-left text-sm ring-1 ring-inset ${
                  contactId === customer.contactId
                    ? 'bg-text-primary text-surface-primary ring-text-primary'
                    : 'ring-border-muted hover:bg-fill-muted/50'
                }`}
              >
                {customer.contactName}
                {customer.currencyCode ? (
                  <span className="opacity-60"> · {customer.currencyCode}</span>
                ) : null}
              </button>
            ))}
          </div>
          <p className="text-xs text-text-muted">
            The draft is priced in USD as quoted, with the quote ref as its reference, and its wine is
            held. Nothing is confirmed in Zoho.
          </p>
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
              disabled={create.isPending}
              onClick={() => create.mutate({ id: quoteId, clientContactId: contactId ?? undefined })}
              className="h-10 rounded-lg border border-text-primary bg-text-primary px-4 text-sm font-medium text-surface-primary disabled:opacity-40"
            >
              {create.isPending ? 'Creating…' : 'Create Zoho draft'}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default QuoteDraftDialog;
