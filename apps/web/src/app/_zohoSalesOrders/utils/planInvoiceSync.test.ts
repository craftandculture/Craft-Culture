import { describe, expect, it } from 'vitest';

import planInvoiceSync from './planInvoiceSync';

describe('planInvoiceSync', () => {
  const now = new Date('2026-12-16T09:15:00Z');

  it('lists everything when nothing is stored', () => {
    expect(planInvoiceSync(null, now).full).toBe(true);
  });

  it('lists everything on the first run of a new UTC day', () => {
    expect(
      planInvoiceSync({ cursor: '2026-12-15T23:50:00Z', fullSweepOn: '2026-12-15' }, now).full,
    ).toBe(true);
  });

  it('lists everything when forced or the cursor is unreadable', () => {
    const state = { cursor: '2026-12-16T09:00:00Z', fullSweepOn: '2026-12-16' };
    expect(planInvoiceSync(state, now, true).full).toBe(true);
    expect(planInvoiceSync({ ...state, cursor: 'nonsense' }, now).full).toBe(true);
  });

  it('otherwise stops 15 minutes before the last run started', () => {
    const plan = planInvoiceSync({ cursor: '2026-12-16T09:00:00Z', fullSweepOn: '2026-12-16' }, now);
    expect(plan.full).toBe(false);
    expect(plan.cutoff?.toISOString()).toBe('2026-12-16T08:45:00.000Z');
  });
});
