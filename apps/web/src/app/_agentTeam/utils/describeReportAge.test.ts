import { describe, expect, it } from 'vitest';

import describeReportAge from './describeReportAge';

describe('describeReportAge', () => {
  const at = new Date('2026-12-20T03:00:00Z');

  it('is current inside 36 hours', () => {
    expect(describeReportAge(at, new Date('2026-12-21T14:59:00Z'))).toEqual({ hours: 35, stale: false });
  });

  it('is stale from 36 hours on', () => {
    expect(describeReportAge(at, new Date('2026-12-21T15:00:00Z'))).toEqual({ hours: 36, stale: true });
  });

  it('never goes negative when clocks disagree', () => {
    expect(describeReportAge(at, new Date('2026-12-20T02:00:00Z'))).toEqual({ hours: 0, stale: false });
  });
});
