import { describe, expect, it } from 'vitest';

import buildApiKeyEmail from './buildApiKeyEmail';

const base = {
  partnerName: 'The Bottle Store',
  keyName: 'POS Integration',
  key: 'cc_live_abc123',
  origin: 'https://wine.craftculture.xyz',
};

describe('buildApiKeyEmail', () => {
  it('gives a catalogue key the catalogue endpoints and docs only', () => {
    const { subject, body } = buildApiKeyEmail({
      ...base,
      permissions: ['read:inventory', 'feed:partner'],
    });

    expect(subject).toBe('Your Craft & Culture API key: The Bottle Store');
    expect(body.includes('https://wine.craftculture.xyz/api/v1/catalogue')).toBe(true);
    expect(body.includes('https://wine.craftculture.xyz/docs/api')).toBe(true);
    expect(body.includes('/account/stock')).toBe(false);
    expect(body.includes('/docs/stock-api')).toBe(false);
  });

  it('gives an own-stock key the account endpoints and tests against them', () => {
    const { body } = buildApiKeyEmail({
      ...base,
      permissions: ['read:own_stock', 'feed:partner'],
    });

    expect(body.includes('/docs/stock-api')).toBe(true);
    expect(body.includes('api/v1/account/openapi.json')).toBe(true);
    expect(body.includes('/catalogue')).toBe(false);
    expect(body.includes('"https://wine.craftculture.xyz/api/v1/account/stock"')).toBe(true);
  });

  it('shows the key exactly once', () => {
    const { body } = buildApiKeyEmail({
      ...base,
      permissions: ['read:inventory', 'read:own_stock'],
    });

    expect(body.split('cc_live_abc123').length - 1).toBe(1);
  });
});
