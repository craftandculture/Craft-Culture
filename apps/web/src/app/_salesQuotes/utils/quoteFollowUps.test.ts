import { describe, expect, it } from 'vitest';

import type { SalesQuoteOptions } from '@/database/schema';

import quoteFollowUps from './quoteFollowUps';

const now = new Date('2026-12-20T09:00:00Z');
const today = '2026-12-20';

const quote = (
  id: string,
  over: { status?: 'draft' | 'published' | 'archived'; validUntil?: string | null; sentAt?: string; options?: SalesQuoteOptions } = {},
) => ({
  id,
  quoteRef: id.toUpperCase(),
  client: 'TBS',
  status: over.status ?? ('published' as const),
  validUntil: over.validUntil === undefined ? '2026-12-31' : over.validUntil,
  publishedAt: null,
  options: { sentAt: over.sentAt ?? '2026-12-19T09:00:00Z', ...over.options },
});

const accepted = (acceptedAt: string) => ({
  acceptance: { acceptedAt, acceptedBy: 'Sam, TBS', name: 'Sam', company: 'TBS', lines: [], totalUsd: 100 },
});

describe('quoteFollowUps', () => {
  it('chases a live quote unanswered after 3 days, not before', () => {
    const { unanswered } = quoteFollowUps(
      [quote('a', { sentAt: '2026-12-17T08:00:00Z' }), quote('b', { sentAt: '2026-12-18T08:00:00Z' })],
      now,
      today,
    );

    expect(unanswered.map((q) => q.id)).toEqual(['a']);
  });

  it('flags a quote expiring today or in the next 2 days', () => {
    const { expiring } = quoteFollowUps(
      [quote('a', { validUntil: '2026-12-20' }), quote('b', { validUntil: '2026-12-22' }), quote('c', { validUntil: '2026-12-23' }), quote('d', { validUntil: '2026-12-19' })],
      now,
      today,
    );

    expect(expiring.map((q) => q.id)).toEqual(['a', 'b']);
  });

  it('chases an acceptance with no Zoho draft after a day', () => {
    const { noDraft, unanswered } = quoteFollowUps(
      [
        quote('a', { sentAt: '2026-12-01T00:00:00Z', options: accepted('2026-12-19T08:00:00Z') }),
        quote('b', { options: accepted('2026-12-20T08:00:00Z') }),
      ],
      now,
      today,
    );

    expect(noDraft.map((q) => q.id)).toEqual(['a']);
    expect(unanswered).toEqual([]);
  });

  it('leaves drafts, lost and archived quotes alone', () => {
    const result = quoteFollowUps(
      [
        quote('a', { status: 'draft', sentAt: '2026-12-01T00:00:00Z' }),
        quote('b', { status: 'archived', sentAt: '2026-12-01T00:00:00Z' }),
        quote('c', { sentAt: '2026-12-01T00:00:00Z', options: { lost: { at: '', by: null, reason: 'x' } } }),
      ],
      now,
      today,
    );

    expect(result.unanswered).toEqual([]);
    expect(result.expiring).toEqual([]);
  });
});
