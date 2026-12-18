import { describe, expect, it } from 'vitest';

import hasOptedOut from './hasOptedOut';

describe('hasOptedOut', () => {
  it('is false with no switches stored', () => {
    expect(hasOptedOut(null, ['status_update'])).toBe(false);
    expect(hasOptedOut({}, ['status_update'])).toBe(false);
  });

  it('is true when the person or an admin switched any of the types off', () => {
    expect(hasOptedOut({ disabledTypes: ['status_update'] }, ['warehouse_daily_summary', 'status_update'])).toBe(true);
    expect(hasOptedOut({ adminDisabledTypes: ['warehouse_daily_summary'] }, ['warehouse_daily_summary'])).toBe(true);
  });

  it('ignores switches for other types', () => {
    expect(hasOptedOut({ disabledTypes: ['po_submitted'] }, ['status_update'])).toBe(false);
  });
});
