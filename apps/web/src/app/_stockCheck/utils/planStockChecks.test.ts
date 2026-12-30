import { describe, expect, it } from 'vitest';

import planStockChecks from './planStockChecks';
import type { StockCheckInputs, StockCheckStockRow } from '../types/StockCheck';

const row = (over: Partial<StockCheckStockRow> = {}): StockCheckStockRow => ({
  id: 'stock-1',
  lwin18: '1012781-2016-12-00750',
  ownerId: 'owner-cc',
  ownerName: 'Craft & Culture',
  ownerType: 'wine_partner',
  productName: 'Chateau Leoville Barton 2016',
  producer: 'Chateau Leoville Barton',
  vintage: 2016,
  category: 'Wine',
  caseConfig: 12,
  bottleSize: '750ml',
  quantityCases: 4,
  openBottles: 0,
  reservedCases: 0,
  availableCases: 4,
  reExportBoeNumber: 'BOE-1',
  lotNumber: 'LOT-1',
  shipmentId: null,
  notForSale: false,
  pickOnly: false,
  locationId: 'loc-a',
  locationCode: 'A-03-02',
  locationType: 'rack',
  createdAt: '2026-11-01T00:00:00.000Z',
  ...over,
});

const inputs = (over: Partial<StockCheckInputs> = {}): StockCheckInputs => ({
  stock: [],
  shipments: [],
  lwinWines: [
    {
      lwin7: '1012781',
      displayName: 'Chateau Leoville Barton',
      producerTitle: 'Chateau',
      producerName: 'Leoville Barton',
      region: 'Bordeaux',
      country: 'France',
    },
  ],
  products: [],
  labelCounts: [],
  counterDrift: [],
  ledgerDiffs: [],
  repacks: [],
  ownershipTransfers: [],
  unofferedCollectorStockIds: [],
  pricingIssues: [],
  zohoCleanupCount: null,
  repackPhotoSince: '2026-12-01T00:00:00.000Z',
  ...over,
});

describe('planStockChecks', () => {
  it('finds nothing on a clean line', () => {
    const plan = planStockChecks(inputs({ stock: [row()] }));
    expect(plan.findings).toEqual([]);
    expect(plan.fixes).toEqual([]);
  });

  it('sends a raw 18-digit LWIN to review, never re-keying it', () => {
    const plan = planStockChecks(inputs({ stock: [row({ lwin18: '101278120161200750' })] }));
    expect(plan.fixes.some((f) => f.field === 'lwin18')).toBe(false);
    expect(plan.findings.map((f) => f.checkKey)).toContain('raw-lwin');
  });

  it('sends a raw LWIN to review when its dashed twin is already in the bay', () => {
    const plan = planStockChecks(
      inputs({ stock: [row({ id: 'raw', lwin18: '101278120161200750' }), row({ id: 'dashed' })] }),
    );
    expect(plan.fixes.some((f) => f.field === 'lwin18')).toBe(false);
    expect(plan.findings.map((f) => f.checkKey)).toContain('raw-lwin-clash');
  });

  it('merges an exact duplicate pair into the oldest row', () => {
    const plan = planStockChecks(
      inputs({
        stock: [
          row({ id: 'newer', createdAt: '2026-11-05T00:00:00.000Z', quantityCases: 1 }),
          row({ id: 'older', createdAt: '2026-11-01T00:00:00.000Z', quantityCases: 3 }),
        ],
      }),
    );
    const merge = plan.fixes.find((f) => f.field === 'merge');
    expect(merge?.targetId).toBe('older');
    expect(JSON.parse(merge!.after!)).toEqual({ id: 'older', cases: 4 });
  });

  it('does not treat two owners of one wine in one bay as duplicates', () => {
    const plan = planStockChecks(
      inputs({ stock: [row({ id: 'a' }), row({ id: 'b', ownerId: 'owner-member', ownerName: 'A member' })] }),
    );
    expect(plan.fixes.some((f) => f.field === 'merge')).toBe(false);
  });

  it('sends a pack mismatch to review with both ways out, and never fixes it', () => {
    const plan = planStockChecks(inputs({ stock: [row({ caseConfig: 6 })] }));
    const finding = plan.findings.find((f) => f.checkKey === 'pack-vs-lwin');
    expect(finding?.what).toContain('stock is filed as 6 to a case, its LWIN says 12');
    expect(finding?.actions.filter((a) => a.kind === 'fixPack')).toHaveLength(2);
    expect(plan.fixes).toEqual([]);
  });

  it('copies the shipment BOE onto a line that has none', () => {
    const plan = planStockChecks(
      inputs({
        stock: [row({ reExportBoeNumber: null, shipmentId: 'ship-1' })],
        shipments: [{ id: 'ship-1', shipmentNumber: 'SHP-1', partnerId: 'owner-cc', status: 'delivered', reExportBoeNumber: ' 2026-BOE-77 ' }],
      }),
    );
    expect(plan.fixes).toEqual([
      expect.objectContaining({ checkKey: 'boe-from-shipment', field: 're_export_boe_number', before: null, after: '2026-BOE-77' }),
    ]);
  });

  it('copies the BOE from another pack of the same wine the owner holds', () => {
    const plan = planStockChecks(
      inputs({
        stock: [
          row({ id: 'six', lwin18: '1164939-2018-06-00750', caseConfig: 6, reExportBoeNumber: '20260503000037' }),
          row({ id: 'one', lwin18: '1164939-2018-01-00750', caseConfig: 1, reExportBoeNumber: null, shipmentId: null }),
        ],
      }),
    );
    expect(plan.fixes).toContainEqual(
      expect.objectContaining({ checkKey: 'boe-from-same-wine', targetId: 'one', after: '20260503000037' }),
    );
    expect(plan.findings.filter((f) => f.group === 'boe')).toEqual([]);
  });

  it('asks a person when the same wine came in under two BOEs, or belongs to someone else', () => {
    const plan = planStockChecks(
      inputs({
        stock: [
          row({ id: 'a', lwin18: '1164939-2018-06-00750', reExportBoeNumber: 'BOE-A' }),
          row({ id: 'b', lwin18: '1164939-2018-12-00750', reExportBoeNumber: 'BOE-B' }),
          row({ id: 'one', lwin18: '1164939-2018-01-00750', reExportBoeNumber: null, shipmentId: null }),
          row({ id: 'theirs', lwin18: '9999999-2018-06-00750', ownerId: 'owner-x', reExportBoeNumber: 'BOE-X' }),
          row({ id: 'mine', lwin18: '9999999-2018-01-00750', reExportBoeNumber: null, shipmentId: null }),
        ],
      }),
    );
    expect(plan.fixes.filter((f) => f.field === 're_export_boe_number')).toEqual([]);
    expect(plan.findings.filter((f) => f.checkKey === 'boe-no-shipment').map((f) => f.stockId).sort()).toEqual(['mine', 'one']);
  });

  it('asks for the BOE once per shipment when the shipment has none either', () => {
    const plan = planStockChecks(
      inputs({
        stock: [
          row({ id: 'a', reExportBoeNumber: null, shipmentId: 'ship-1' }),
          row({ id: 'b', reExportBoeNumber: '', shipmentId: 'ship-1', locationId: 'loc-b' }),
        ],
        shipments: [{ id: 'ship-1', shipmentNumber: 'SHP-1', partnerId: 'owner-cc', status: 'delivered', reExportBoeNumber: null }],
      }),
    );
    expect(plan.findings.filter((f) => f.checkKey === 'boe-shipment-blank')).toHaveLength(1);
    expect(plan.fixes).toEqual([]);
  });

  it('inherits a repacked line’s BOE and lot from its source, else asks', () => {
    const source = row({ id: 'src', reExportBoeNumber: 'BOE-SRC', lotNumber: 'LOT-SRC', quantityCases: 0 });
    const target = row({ id: 'tgt', lwin18: '1012781-2016-06-00750', caseConfig: 6, reExportBoeNumber: null, lotNumber: null });
    // Its original line gone, but the same wine in another pack carries the BOE
    const orphan = row({ id: 'tgt2', lwin18: '1012781-2016-03-00750', caseConfig: 3, reExportBoeNumber: null, locationId: 'loc-b' });
    // A different wine with nothing to copy from anywhere
    const lost = row({ id: 'tgt3', lwin18: '1099999-2016-03-00750', caseConfig: 3, reExportBoeNumber: null, locationId: 'loc-b' });
    const plan = planStockChecks(
      inputs({
        stock: [source, target, orphan, lost],
        repacks: [
          { id: 'r1', repackNumber: 'RP-1', sourceStockId: 'src', targetStockIds: ['tgt'], performedAt: '2026-12-20T00:00:00.000Z', hasPhoto: true, reversed: false },
          { id: 'r2', repackNumber: 'RP-2', sourceStockId: null, targetStockIds: ['tgt2'], performedAt: '2026-12-20T00:00:00.000Z', hasPhoto: true, reversed: false },
          { id: 'r3', repackNumber: 'RP-3', sourceStockId: null, targetStockIds: ['tgt3'], performedAt: '2026-12-20T00:00:00.000Z', hasPhoto: true, reversed: false },
        ],
      }),
    );
    expect(plan.fixes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ targetId: 'tgt', field: 're_export_boe_number', after: 'BOE-SRC' }),
        expect.objectContaining({ targetId: 'tgt', field: 'lot_number', after: 'LOT-SRC' }),
        expect.objectContaining({ targetId: 'tgt2', field: 're_export_boe_number', after: 'BOE-SRC' }),
      ]),
    );
    const noBoe = plan.findings.filter((f) => f.checkKey === 'repack-no-boe');
    expect(noBoe.map((f) => f.recordKey)).toEqual(['tgt3']);
    // The repack check owns repacked lines: no second BOE card for them
    expect(plan.findings.some((f) => f.checkKey === 'boe-no-shipment')).toBe(false);
  });

  it('holds a member’s wine on the price list with no offer behind it, without asking', () => {
    const member = row({ id: 'm1', ownerId: 'member', ownerName: 'A member', ownerType: 'private_collector' });
    const offered = row({ id: 'm2', ownerId: 'member', ownerName: 'A member', ownerType: 'private_collector', locationId: 'loc-b' });
    const held = row({ id: 'm3', ownerId: 'member', ownerName: 'A member', ownerType: 'private_collector', locationId: 'loc-c', notForSale: true });
    const plan = planStockChecks(
      inputs({ stock: [member, offered, held], unofferedCollectorStockIds: ['m1', 'm3'] }),
    );
    const holds = plan.fixes.filter((f) => f.checkKey === 'member-wine-hold');
    expect(holds.map((f) => [f.targetId, f.field, f.before, f.after])).toEqual([['m1', 'not_for_sale', 'false', 'true']]);
    expect(plan.findings.some((f) => f.group === 'owner')).toBe(false);
  });

  it('retires case labels left behind once a wine has left the building', () => {
    const gone = row({ id: 'g1', quantityCases: 0, availableCases: 0 });
    const plan = planStockChecks(
      inputs({
        stock: [gone],
        labelCounts: [{ lwin18: gone.lwin18, locationId: 'loc-a', active: 2, labelIds: ['l1', 'l2'] }],
      }),
    );
    const retire = plan.fixes.filter((f) => f.field === 'retire_labels');
    expect(retire.map((f) => f.before)).toEqual([JSON.stringify(['l1', 'l2'])]);
    expect(plan.findings.some((f) => f.checkKey === 'labels-vs-cases')).toBe(false);
  });

  it('asks about leftover labels when the wine is still held in another bay', () => {
    const empty = row({ id: 'e1', quantityCases: 0, availableCases: 0 });
    const elsewhere = row({ id: 'e2', locationId: 'loc-b', locationCode: 'B-01-01', quantityCases: 2, availableCases: 2 });
    const plan = planStockChecks(
      inputs({
        stock: [empty, elsewhere],
        labelCounts: [{ lwin18: empty.lwin18, locationId: 'loc-a', active: 2, labelIds: ['l1', 'l2'] }],
      }),
    );
    expect(plan.fixes.some((f) => f.field === 'retire_labels')).toBe(false);
    expect(plan.findings.map((f) => f.checkKey)).toContain('labels-vs-cases');
  });

  it('counts label retirements apart from the 200-fix cap', () => {
    const stock = Array.from({ length: 300 }, (_, i) =>
      row({ id: `z${i}`, lwin18: `1012781-20${String(10 + (i % 15)).padStart(2, '0')}-12-${String(i).padStart(5, '0')}`, locationId: `loc-${i}`, quantityCases: 0, availableCases: 0 }),
    );
    const plan = planStockChecks(
      inputs({
        stock,
        labelCounts: stock.map((r) => ({ lwin18: r.lwin18, locationId: r.locationId, active: 1, labelIds: [`lab-${r.id}`] })),
      }),
    );
    expect(plan.fixes.filter((f) => f.field === 'retire_labels')).toHaveLength(300);
    expect(plan.capped).toBe(false);
  });

  it('applies none when more than 200 safe fixes are due', () => {
    const stock = Array.from({ length: 201 }, (_, i) =>
      row({ id: `s${i}`, locationId: `loc-${i}`, reExportBoeNumber: null, shipmentId: 'ship-1' }),
    );
    const plan = planStockChecks(
      inputs({
        stock,
        shipments: [{ id: 'ship-1', shipmentNumber: 'SHP-1', partnerId: 'owner-cc', status: 'delivered', reExportBoeNumber: 'BOE-9' }],
      }),
    );
    expect(plan.fixes).toHaveLength(201);
    expect(plan.capped).toBe(true);
    expect(plan.toApply).toEqual([]);
  });

  it('applies all at exactly 200', () => {
    const stock = Array.from({ length: 200 }, (_, i) =>
      row({ id: `s${i}`, locationId: `loc-${i}`, reExportBoeNumber: null, shipmentId: 'ship-1' }),
    );
    const plan = planStockChecks(
      inputs({
        stock,
        shipments: [{ id: 'ship-1', shipmentNumber: 'SHP-1', partnerId: 'owner-cc', status: 'delivered', reExportBoeNumber: 'BOE-9' }],
      }),
    );
    expect(plan.capped).toBe(false);
    expect(plan.toApply).toHaveLength(200);
  });

  it('fills a blank producer from the LWIN record', () => {
    const plan = planStockChecks(inputs({ stock: [row({ producer: null })] }));
    expect(plan.fixes).toEqual([
      expect.objectContaining({ field: 'producer', after: 'Chateau Leoville Barton' }),
    ]);
  });

  it('flags a name that disagrees with its LWIN', () => {
    const plan = planStockChecks(
      inputs({ stock: [row({ productName: 'Racines Sparkling Sta. Rita Hills 2016' })] }),
    );
    expect(plan.findings.map((f) => f.checkKey)).toContain('name-vs-lwin');
  });
});
