import { describe, expect, it } from 'vitest';

import publishProblems from './publishProblems';

const line = (busd: number, oos = false) => ({ wine: 'Chateau Margaux', vintage: '2012', busd, oos });

describe('publishProblems', () => {
  it('passes a priced quote with a future validity date', () => {
    expect(publishProblems({ lines: [line(100)], validUntil: '2026-12-31', today: '2026-12-20' })).toEqual([]);
  });

  it('refuses a line on offer at no price, but not a sold-out one', () => {
    const problems = publishProblems({
      lines: [line(0), line(0, true), line(-1)],
      validUntil: '2026-12-31',
      today: '2026-12-20',
    });

    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('These lines have no price');
  });

  it('requires a validity date that has not passed', () => {
    expect(publishProblems({ lines: [line(100)], validUntil: null, today: '2026-12-20' })).toEqual([
      'Set a valid-until date before publishing.',
    ]);
    expect(publishProblems({ lines: [line(100)], validUntil: '2026-12-19', today: '2026-12-20' })[0]).toContain(
      'has passed',
    );
  });
});
