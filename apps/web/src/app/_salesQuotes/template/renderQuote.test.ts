import { describe, expect, it } from 'vitest';

import renderQuote from './renderQuote';

const quote = (acceptUrl?: string) => ({
  slug: 'tbs-1220-ab12',
  quoteRef: 'TBS-1220',
  client: 'The Bottle Store',
  eyebrow: 'Indicative Quotation',
  h1: 'Fine Wine Quotation',
  subtitle: null,
  lines: [
    {
      lwin18: '1012781-2012-06-00750',
      wine: 'Chateau Margaux',
      vintage: '2012',
      size: 75,
      pack: 6,
      avail: 24,
      qty: 6,
      busd: 100.4,
      region: 'Bordeaux',
    },
  ],
  options: { orderUnit: 'case' as const, extraCol: { label: 'TBS UAE × 1.18', multiplier: 1.18 } },
  validUntil: '2026-12-31',
  acceptUrl,
});

const scripts = (html: string) =>
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1] ?? '');

describe('renderQuote', () => {
  it('offers whole cases and tags each row with its stored position', () => {
    const html = renderQuote(quote());

    expect(html).toContain('data-idx="0"');
    expect(html).toContain('value="1"');
    expect(html).not.toContain('Accept quotation');
  });

  it('multiplies the extra column from the unrounded case price', () => {
    // 100.4 × 6 = 602.4 per case; × 1.18 = 710.832 → 711 (rounding first gave 602 × 1.18 = 710)
    expect(renderQuote(quote())).toContain('data-xusd="711"');
  });

  it('adds an accept form whose script parses', () => {
    const html = renderQuote(quote('/q/tbs-1220-ab12/accept'));

    expect(html).toContain('Accept quotation');
    expect(html).toContain('"/q/tbs-1220-ab12/accept"');
    for (const body of scripts(html)) {
      expect(() => new Function(body)).not.toThrow();
    }
  });
});
