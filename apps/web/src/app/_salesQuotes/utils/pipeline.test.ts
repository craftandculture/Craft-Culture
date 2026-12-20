import { describe, expect, it } from 'vitest';

import type { SalesQuoteAcceptance, SalesQuoteOptions } from '@/database/schema';

import pipelineSummary from './pipelineSummary';
import quoteStage from './quoteStage';

const acceptance = (totalUsd: number): SalesQuoteAcceptance => ({
  acceptedAt: '2026-12-18T10:00:00Z',
  acceptedBy: 'Sam Lee, TBS',
  name: 'Sam Lee',
  company: 'TBS',
  lines: [],
  totalUsd,
});

describe('quoteStage', () => {
  const quote = (over: { status?: 'draft' | 'published' | 'archived'; validUntil?: string; options?: SalesQuoteOptions } = {}) => ({
    status: over.status ?? ('published' as const),
    validUntil: over.validUntil ?? '2026-12-31',
    options: over.options ?? {},
  });

  it('moves from sent to viewed to accepted to ordered', () => {
    expect(quoteStage(quote(), '2026-12-20')).toBe('sent');
    expect(quoteStage(quote({ options: { viewCount: 1 } }), '2026-12-20')).toBe('viewed');
    expect(quoteStage(quote({ options: { acceptance: acceptance(1) } }), '2026-12-20')).toBe('accepted');
    expect(
      quoteStage(
        quote({ options: { acceptance: acceptance(1), zohoDraft: { salesOrderId: '1', salesOrderNumber: 'SO-1', at: '', by: null, held: true } } }),
        '2026-12-20',
      ),
    ).toBe('ordered');
  });

  it('shows a lapsed open quote as expired and a lost one as lost', () => {
    expect(quoteStage(quote({ validUntil: '2026-12-19' }), '2026-12-20')).toBe('expired');
    expect(quoteStage(quote({ status: 'archived', options: { lost: { at: '', by: null, reason: 'price' } } }), '2026-12-20')).toBe('lost');
    expect(quoteStage(quote({ status: 'draft' }), '2026-12-20')).toBe('draft');
  });
});

describe('pipelineSummary', () => {
  const now = new Date('2026-12-20T12:00:00Z');

  it('counts quotes sent in the window and what was accepted', () => {
    const summary = pipelineSummary(
      [
        { publishedAt: new Date('2026-12-10'), totalUsd: 10000, options: { acceptance: acceptance(6000) } },
        { publishedAt: new Date('2026-12-12'), totalUsd: 5000, options: { lost: { at: '', by: null, reason: 'x' } } },
        { publishedAt: new Date('2026-12-15'), totalUsd: 3000, options: {} },
        { publishedAt: new Date('2026-09-01'), totalUsd: 9000, options: { acceptance: acceptance(9000) } },
        { publishedAt: null, totalUsd: 1000, options: {} },
      ],
      now,
      30,
    );

    expect(summary).toEqual({ sent: 3, accepted: 1, lost: 1, rate: 1 / 3, sentUsd: 18000, acceptedUsd: 6000 });
  });

  it('has no rate when nothing was sent', () => {
    expect(pipelineSummary([], now, 90).rate).toBeNull();
  });
});
