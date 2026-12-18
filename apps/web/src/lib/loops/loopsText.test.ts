import { describe, expect, it } from 'vitest';

import loopsText, { LOOPS_BLANK } from './loopsText';

describe('loopsText', () => {
  it('keeps text and fills blanks', () => {
    expect(loopsText('Pauillac, Bordeaux')).toBe('Pauillac, Bordeaux');
    expect(loopsText('')).toBe(LOOPS_BLANK);
    expect(loopsText('  ')).toBe(LOOPS_BLANK);
    expect(loopsText(null)).toBe(LOOPS_BLANK);
  });
});
