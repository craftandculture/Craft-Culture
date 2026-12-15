import { describe, expect, it } from 'vitest';

import { OWNER_TONES, buildOwnerTones, cleanOwnerName, ownerKeyOf } from './ownerTones';

describe('ownerTones', () => {
  it('gives the shipment owner the first tone and each other owner its own', () => {
    const tones = buildOwnerTones(
      [{ overrideOwnerId: null }, { overrideOwnerId: 'cru' }, { overrideOwnerId: 'cult' }, { overrideOwnerId: 'cru' }],
      'cc',
    );
    expect(tones.size).toBe(3);
    expect(tones.get('')).toBe(OWNER_TONES[0]);
    expect(tones.get('cru')).toBe(OWNER_TONES[1]);
    expect(tones.get('cult')).toBe(OWNER_TONES[2]);
  });

  it('treats an override naming the shipment owner as the shipment owner', () => {
    expect(ownerKeyOf({ overrideOwnerId: 'cc' }, 'cc')).toBe('');
    expect(buildOwnerTones([{ overrideOwnerId: 'cc' }], 'cc').size).toBe(1);
  });

  it('drops the merge annotation from a retired partner name', () => {
    expect(cleanOwnerName('Craft & Culture (merged into Craft & Culture)')).toBe('Craft & Culture');
    expect(cleanOwnerName('Cru Wine')).toBe('Cru Wine');
  });
});
