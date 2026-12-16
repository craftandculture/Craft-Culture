/** What the invoice sync remembers between runs (the `settings` row) */
export interface InvoiceSyncState {
  /** When the last successful run started (ISO) */
  cursor?: string;
  /** UTC day (YYYY-MM-DD) of the last complete listing */
  fullSweepOn?: string;
}

/** Runs re-read this much before the cursor, for clock skew and slow writes */
const OVERLAP_MS = 15 * 60 * 1000;

/**
 * Decide whether this invoice sync lists everything or only recent changes
 *
 * A full listing (every invoice, needed to spot deletions) runs at most once
 * a UTC day; every other run pages newest-modified-first and stops once it
 * passes the last run's start, less a 15-minute overlap. Anything missing or
 * unreadable in the stored state means a full listing, as before.
 *
 * @example
 *   planInvoiceSync({ cursor: '2026-12-16T09:00:00Z', fullSweepOn: '2026-12-16' }, new Date('2026-12-16T09:15:00Z'));
 *   // { full: false, cutoff: 2026-12-16T08:45:00Z }
 *
 * @param state - What the last runs stored, or null
 * @param now - This run's start
 * @param forceFull - Ask for a full listing regardless
 * @returns full, and the cutoff to stop paging at when not full
 */
const planInvoiceSync = (state: InvoiceSyncState | null, now: Date, forceFull = false) => {
  const today = now.toISOString().slice(0, 10);
  const cursorTime = state?.cursor ? new Date(state.cursor).getTime() : NaN;

  if (
    forceFull ||
    !state ||
    state.fullSweepOn !== today ||
    Number.isNaN(cursorTime) ||
    cursorTime > now.getTime()
  ) {
    return { full: true as const, cutoff: null };
  }

  return { full: false as const, cutoff: new Date(cursorTime - OVERLAP_MS) };
};

export default planInvoiceSync;
