'use client';

import { IconPencil } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

import { useTRPCClient } from '@/lib/trpc/browser';

import EffectsPanel from './EffectsPanel';
import purposeTone from './purposeTone';
import type { DemandRow } from '../data/getOpenDemand';
import type { LoadedAllocation, LoadedLine } from '../data/loadPurchases';
import type { AllocationInput } from '../schemas/allocationSchema';
import describeAllocation from '../utils/describeAllocation';
import purposes from '../utils/purposes';
import type { Purpose } from '../utils/purposes';

export interface LinePurposesProps {
  line: LoadedLine;
  suggestions: DemandRow[];
  distributors: { id: string; name: string }[];
  /** Suggested from Kevin's note, not yet saved */
  fromNote?: AllocationInput[];
}

const toInput = (a: LoadedAllocation): AllocationInput => ({
  bottles: a.bottles,
  purpose: a.purpose as AllocationInput['purpose'],
  distributorId: a.distributorId,
  distributorName: a.distributorName,
  pcoItemId: a.pcoItemId,
  pcoId: a.pcoId,
  pcoNumber: a.pcoNumber,
  soItemId: a.soItemId,
  soId: a.soId,
  soNumber: a.soNumber,
  clientName: a.clientName,
  orderRef: a.orderRef,
  note: a.note,
});

const fromDemand = (d: DemandRow, bottles: number): AllocationInput => ({
  bottles,
  purpose: d.purpose,
  distributorId: d.distributorId,
  distributorName: d.distributorName,
  pcoItemId: d.pcoItemId,
  pcoId: d.pcoId,
  pcoNumber: d.pcoNumber,
  soItemId: d.soItemId,
  soId: d.soId,
  soNumber: d.soNumber,
  clientName: d.clientName,
});

/**
 * Why a line's bottles were bought: pills to read and change, links to the
 * orders waiting for this wine, and the quick purposes for the rest
 *
 * A change to wine not yet landed only changes the plan, so it saves at once
 * with an Undo. Once bottles are on the shelf, the panel says what will
 * happen (reservations, held/for sale, a warehouse move) and waits for
 * Confirm.
 */
const LinePurposes = ({ line, suggestions, distributors, fromNote }: LinePurposesProps) => {
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [draft, setDraft] = useState<AllocationInput | null>(null);
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState<{ next: AllocationInput[]; effects: string[]; refused: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  const current = line.allocations.map(toInput);
  const refresh = () => queryClient.invalidateQueries({ queryKey: [['buying']] });

  const save = async (next: AllocationInput[], why?: string) => {
    setBusy(true);
    try {
      const preview = await trpcClient.buying.setLineAllocations.mutate({ lineId: line.id, allocations: next, reason: why || null });
      if (preview.refused || line.landedBottles > 0) {
        setPending({ next, effects: preview.effects, refused: preview.refused });
        return;
      }
      await trpcClient.buying.setLineAllocations.mutate({ lineId: line.id, allocations: next, reason: why || null, confirm: true });
      const before = current;
      toast.success('Saved. Plan only: nothing has landed yet.', {
        action: {
          label: 'Undo',
          onClick: () =>
            void trpcClient.buying.setLineAllocations
              .mutate({ lineId: line.id, allocations: before, reason: 'Undo', confirm: true })
              .then(refresh),
        },
      });
      setEditing(null);
      setDraft(null);
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Not saved');
    } finally {
      setBusy(false);
    }
  };

  const confirmPending = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      await trpcClient.buying.setLineAllocations.mutate({ lineId: line.id, allocations: pending.next, reason: reason || null, confirm: true });
      toast.success('Saved. Stock and orders updated; any warehouse move is on the Buying page.');
      setPending(null);
      setEditing(null);
      setDraft(null);
      setReason('');
      await refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Not saved');
    } finally {
      setBusy(false);
    }
  };

  const startNew = (purpose: AllocationInput['purpose']) => {
    setEditing('new');
    setDraft({ bottles: line.untagged, purpose, distributorId: null, distributorName: null });
  };

  const commitDraft = () => {
    if (!draft) return;
    const next = editing === 'new' ? [...current, draft] : current.map((a, i) => (i === editing ? draft : a));
    void save(next.filter((a) => a.bottles > 0), reason);
  };

  const needsDistributor = draft ? purposes[draft.purpose as Purpose].needsDistributor : false;
  const pill = 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset';

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {line.allocations.map((a, index) => (
        <button
          key={a.id}
          type="button"
          title="Change"
          onClick={() => {
            setEditing(index);
            setDraft(toInput(a));
          }}
          className={`${pill} ${purposeTone[a.purpose] ?? ''}`}
        >
          {describeAllocation(a)} ({a.bottles}) <IconPencil size={11} />
          {a.appliedAt && <span className="opacity-70">· done</span>}
        </button>
      ))}

      {line.untagged > 0 && (
        <>
          <span className="rounded-md bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
            {line.untagged} btl need a purpose
          </span>
          {fromNote?.map((a) => (
            <button
              key={`${a.purpose}-${a.distributorId}-${a.pcoItemId}-${a.bottles}`}
              type="button"
              onClick={() => void save([...current, { ...a, bottles: Math.min(a.bottles, line.untagged) }])}
              className={`${pill} border border-dashed ${purposeTone[a.purpose] ?? ''}`}
            >
              From your note: {describeAllocation(a)} ({Math.min(a.bottles, line.untagged)}) · Accept
            </button>
          ))}
          {suggestions.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => void save([...current, fromDemand(d, Math.min(line.untagged, d.bottles - d.covered))])}
              className={`${pill} border border-dashed ${purposeTone[d.purpose] ?? ''}`}
              title="Waiting for this wine"
            >
              {d.pcoNumber ?? d.soNumber ?? d.distributorName}: {d.clientName ?? d.distributorName} waits for {d.bottles - d.covered} · Link
            </button>
          ))}
          {(Object.keys(purposes) as Purpose[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => (key === 'stock' ? void save([...current, { bottles: line.untagged, purpose: 'stock' }]) : startNew(key))}
              className="rounded-full border border-dashed border-border-muted px-2.5 py-0.5 text-xs text-text-muted hover:border-solid hover:text-text-primary"
            >
              {purposes[key].label}
              {key === 'stock' ? '' : '…'}
            </button>
          ))}
        </>
      )}

      {line.allocations.length > 0 && line.untagged === 0 && line.allocations.length < 6 && (
        <button
          type="button"
          onClick={() => {
            const last = current[current.length - 1];
            if (!last || last.bottles < 2) return;
            const half = Math.floor(last.bottles / 2);
            void save([...current.slice(0, -1), { ...last, bottles: last.bottles - half }]);
          }}
          className="text-xs text-text-muted underline underline-offset-2"
        >
          Split
        </button>
      )}

      {draft && editing !== null && !pending && (
        <div className="mt-1 w-full space-y-2 rounded-xl border border-border-muted bg-surface-secondary/60 p-3 text-sm">
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(purposes) as Purpose[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setDraft({ ...draft, purpose: key, ...(purposes[key].needsDistributor ? {} : { distributorId: null, distributorName: null }) })}
                className={`${pill} ${draft.purpose === key ? purposeTone[key] : 'bg-surface-primary text-text-muted ring-border-muted'}`}
              >
                {purposes[key].label}
              </button>
            ))}
          </div>
          {needsDistributor && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs text-text-muted">Distributor</span>
              {distributors.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => setDraft({ ...draft, distributorId: d.id, distributorName: d.name })}
                  className={`${pill} ${draft.distributorId === d.id ? 'bg-slate-100 text-slate-800 ring-slate-300 dark:bg-slate-500/20 dark:text-slate-100' : 'bg-surface-primary text-text-muted ring-border-muted'}`}
                >
                  {d.name}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <label className="flex items-center gap-1 text-xs text-text-muted">
              Bottles
              <input
                type="number"
                min={1}
                max={line.bottles}
                value={draft.bottles}
                onChange={(e) => setDraft({ ...draft, bottles: Number(e.target.value) })}
                className="w-20 rounded-md border border-border-muted bg-surface-primary px-2 py-1 text-sm text-text-primary"
              />
            </label>
            {(draft.purpose === 'private_client' || draft.purpose === 'preorder') && (
              <input
                placeholder={draft.purpose === 'private_client' ? 'Client name (if no PCO yet)' : 'Their pre-order ref'}
                value={(draft.purpose === 'private_client' ? draft.clientName : draft.orderRef) ?? ''}
                onChange={(e) =>
                  setDraft(draft.purpose === 'private_client' ? { ...draft, clientName: e.target.value } : { ...draft, orderRef: e.target.value })
                }
                className="min-w-0 flex-1 rounded-md border border-border-muted bg-surface-primary px-2 py-1 text-sm"
              />
            )}
            <input
              placeholder="Reason (optional), e.g. Ahmed cancelled"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="min-w-0 flex-1 rounded-md border border-border-muted bg-surface-primary px-2 py-1 text-sm"
            />
          </div>
          {suggestions.length > 0 && (draft.purpose === 'private_client' || draft.purpose === 'preorder') && (
            <div className="flex flex-wrap gap-1.5">
              <span className="text-xs text-text-muted">Waiting for this wine:</span>
              {suggestions
                .filter((d) => d.purpose === draft.purpose)
                .map((d) => (
                  <button key={d.id} type="button" onClick={() => setDraft(fromDemand(d, draft.bottles))} className="rounded-md border border-border-muted bg-surface-primary px-2 py-0.5 text-xs">
                    {d.pcoNumber ?? d.soNumber} · {d.clientName ?? d.distributorName}
                  </button>
                ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy || (needsDistributor && !draft.distributorId)}
              onClick={commitDraft}
              className="rounded-lg bg-text-primary px-3 py-1.5 text-sm font-medium text-surface-primary disabled:opacity-40"
            >
              {editing === 'new' ? 'Add purpose' : 'Change purpose'}
            </button>
            {editing !== 'new' && (
              <button
                type="button"
                onClick={() => void save(current.filter((_, i) => i !== editing), reason)}
                className="rounded-lg border border-border-muted bg-surface-primary px-3 py-1.5 text-sm font-medium shadow-sm"
              >
                Remove
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setDraft(null);
              }}
              className="rounded-lg border border-border-muted bg-surface-primary px-3 py-1.5 text-sm font-medium shadow-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {pending && (
        <div className="mt-1 w-full">
          <EffectsPanel
            title="Before this is saved"
            effects={pending.effects}
            refused={pending.refused}
            busy={busy}
            confirmLabel="Change purpose"
            onConfirm={() => void confirmPending()}
            onCancel={() => setPending(null)}
          />
        </div>
      )}
    </div>
  );
};

export default LinePurposes;
