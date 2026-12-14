'use client';

export interface EffectsPanelProps {
  title: string;
  effects: string[];
  refused?: string | null;
  busy?: boolean;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * What a button is about to do, said before it does it (Kevin, 14 Dec 2026)
 *
 * Every action that changes stock, an order, a shipment or Zoho shows this
 * first; nothing happens until Confirm.
 */
const EffectsPanel = ({ title, effects, refused, busy, confirmLabel, onConfirm, onCancel }: EffectsPanelProps) => (
  <div className="w-full space-y-2 rounded-xl border border-border-muted bg-surface-secondary/60 p-3 text-sm">
    <p className="font-semibold">{title}</p>
    {refused ? (
      <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700 dark:bg-red-500/10 dark:text-red-300">{refused}</p>
    ) : (
      <ul className="list-disc space-y-0.5 pl-5 text-text-muted">
        {effects.map((effect) => (
          <li key={effect}>{effect}</li>
        ))}
      </ul>
    )}
    <div className="flex flex-wrap gap-2 pt-1">
      {!refused && (
        <button
          type="button"
          disabled={busy}
          onClick={onConfirm}
          className="rounded-lg bg-text-primary px-3 py-1.5 text-sm font-medium text-surface-primary disabled:opacity-50"
        >
          {busy ? 'Working…' : confirmLabel}
        </button>
      )}
      <button
        type="button"
        onClick={onCancel}
        className="rounded-lg border border-border-muted bg-surface-primary px-3 py-1.5 text-sm font-medium shadow-sm"
      >
        {refused ? 'Close' : 'Cancel'}
      </button>
    </div>
  </div>
);

export default EffectsPanel;
