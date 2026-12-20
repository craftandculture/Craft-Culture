import { describe, expect, it } from 'vitest';

import inboundPricingInput from './inboundPricingInput';
import priceListPrice, { mandateFloorPerBottle } from './priceListPrice';
import pricePricingManagerRow from './pricePricingManagerRow';
import stockPricingInput from './stockPricingInput';
import type { StockPricingRaw } from './stockPricingInput';
import PRICE_LIST_RATES from '../constants/priceListRates';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A lot of one wine as wms_stock + lotShipmentCost return it */
interface Lot {
  receivedAt: Date;
  productCost: number | null;
  landedCost: number | null;
  ownLine: boolean;
}

/**
 * The `(wine, owner)` group stockPricingSelect builds: the newest lot's cost
 * (array_agg … ORDER BY received_at DESC)[1]), the owner's figures alongside.
 */
const group = (
  lots: Lot[],
  rest: Omit<StockPricingRaw, 'lotProductCost' | 'lotLandedCost' | 'lotOwnLine'>,
): StockPricingRaw => {
  const newest = [...lots].sort(
    (a, b) => b.receivedAt.getTime() - a.receivedAt.getTime(),
  )[0];

  return {
    category: 'Wine',
    isCraftCulture: 0,
    isZeroTransferOwner: 0,
    ...rest,
    lotProductCost: newest?.productCost ?? null,
    lotLandedCost: newest?.landedCost ?? null,
    lotOwnLine: newest?.ownLine ?? null,
  };
};

/** What the Pricing Manager shows for a row when it opens on All owners */
const pmShows = (raw: StockPricingRaw) =>
  pricePricingManagerRow(stockPricingInput(raw), {
    ownerSelected: false,
    effInbondPct: 10,
    effPcPct: null,
    inBondMarkupPct: 10,
    pcMarginPct: 0,
  });

const lot = (
  productCost: number,
  landedCost: number,
  receivedAt: string,
  ownLine = true,
): Lot => ({
  productCost,
  landedCost,
  receivedAt: new Date(receivedAt),
  ownLine,
});

describe('priceListPrice', () => {
  it('opens the Pricing Manager on the rates the price lists use', () => {
    expect(PRICE_LIST_RATES).toMatchObject({
      ownerSelected: false,
      inBondMarkupPct: 10,
      pcMarginPct: 0,
    });
  });

  it('prices a single owner with a single lot as before', () => {
    const raw = group([lot(100, 120, '2026-05-01')], {});
    const { ibPerBottle, pcPerBottle } = priceListPrice([
      stockPricingInput(raw),
    ]);

    // 100 import + 20 freight + 2.50 transfer, at the 10% default
    expect(round2(ibPerBottle)).toBe(round2(122.5 / 0.9));
    expect(round2(ibPerBottle)).toBe(round2(pmShows(raw).inBond ?? 0));
    expect(pcPerBottle).toBe(0);
  });

  it('takes the newest lot, not the dearest one or the largest freight', () => {
    // Fourrier Chambolle 1er VV 2021: two lots, the newer one cheaper
    const raw = group(
      [lot(282.07, 330, '2026-03-01'), lot(170, 185, '2026-09-01')],
      { ownerInbondPct: 12 },
    );
    const { ibPerBottle } = priceListPrice([stockPricingInput(raw)]);

    expect(round2(ibPerBottle)).toBe(round2((170 + 15 + 2.5) / 0.88));
    expect(round2(ibPerBottle)).toBe(round2(pmShows(raw).inBond ?? 0));
  });

  it('prices each owner on their own figures and lists the lower price', () => {
    const ihab = group([lot(80, 95, '2026-06-01')], {
      costOverridePerBottle: 10,
      ownerInbondPct: 15,
    });
    const crurated = group([lot(90, 100, '2026-07-01')], {
      isZeroTransferOwner: 1,
      b2bMarginPct: 5,
    });
    const ihabIb = round2((80 + 15 + 2.5 + 10) / 0.85); // 126.47
    const cruratedIb = round2((90 + 10 + 0) / 0.95); // 105.26

    const { ibPerBottle } = priceListPrice([
      stockPricingInput(ihab),
      stockPricingInput(crurated),
    ]);

    // The lower price, but never below the dearer holder's landed cost (Ihab: 107.50)
    expect(ibPerBottle).toBe(Math.max(Math.min(ihabIb, cruratedIb), 80 + 15 + 2.5 + 10));

    // The old mix: Crurated's import and freight with Ihab's override and margin
    const mixed = (90 + 15 + 2.5 + 10) / 0.85;
    expect(round2(ibPerBottle)).not.toBe(round2(mixed));
  });

  it('lists several holders at the lowest price any of them set, never an average', () => {
    /*
      In Bond 122.22 and 100, landed 110 and 90: the line takes the lower
      price, raised to the dearer holder's landed cost so neither sells at a loss
    */
    const dear = group([lot(100, 110, '2026-06-01')], { isZeroTransferOwner: 1 });
    const cheap = group([lot(80, 90, '2026-06-01')], { isZeroTransferOwner: 1 });
    const unpriced = group([], {});
    const holders = [stockPricingInput(dear), stockPricingInput(cheap)];

    expect(priceListPrice(holders).ibPerBottle).toBe(110);
    // An unpriced holder has no price to offer, so it cannot pull the line to 0
    expect(
      priceListPrice([...holders, stockPricingInput(unpriced)]).ibPerBottle,
    ).toBe(110);
    // A single holder is never floored at anyone else's cost
    expect(priceListPrice([stockPricingInput(cheap)]).ibPerBottle).toBe(100);

    // Never under the highest live ask, grossed up
    expect(round2(priceListPrice(holders, 110).ibPerBottle)).toBe(
      round2(110 / 0.95),
    );

    // A mandate agreed at 10% floors at ask ÷ 0.9, not ask ÷ 0.95
    expect(
      round2(priceListPrice(holders, 110, undefined, mandateFloorPerBottle(110, 10)).ibPerBottle),
    ).toBe(round2(110 / 0.9));
  });

  it('grosses a mandate floor up at its agreed commission, else the higher house rate', () => {
    expect(mandateFloorPerBottle(95)).toBeCloseTo(100, 10);
    expect(mandateFloorPerBottle(90, 10)).toBeCloseTo(100, 10);
    expect(mandateFloorPerBottle(0, 10)).toBe(0);
  });

  it('applies the transfer and logistics rule of the owner, not of another', () => {
    const noFreight = (owner: Partial<StockPricingRaw>) =>
      group([{ ...lot(100, 100, '2026-06-01'), landedCost: null }], owner);

    const cc = priceListPrice([
      stockPricingInput(noFreight({ isCraftCulture: 1 })),
    ]);
    const crurated = priceListPrice([
      stockPricingInput(noFreight({ isZeroTransferOwner: 1 })),
    ]);
    const partner = priceListPrice([stockPricingInput(noFreight({}))]);

    // C&C wine: $22.50 logistics fallback + $2.50 transfer
    expect(round2(cc.ibPerBottle)).toBe(round2(125 / 0.9));
    // Crurated: no logistics fallback, $0 transfer
    expect(round2(crurated.ibPerBottle)).toBe(round2(100 / 0.9));
    // Any other partner: no logistics fallback, $2.50 transfer
    expect(round2(partner.ibPerBottle)).toBe(round2(102.5 / 0.9));

    // Two holders: each keeps their own rule; the list takes the lower, but
    // never below C&C's landed 125, or C&C's bottles would sell at a loss
    const both = priceListPrice([
      stockPricingInput(noFreight({ isCraftCulture: 1 })),
      stockPricingInput(noFreight({ isZeroTransferOwner: 1 })),
    ]);
    expect(both.ibPerBottle).toBe(125);
  });

  it('derives PC from the rounded In Bond price, as the Pricing Manager does', () => {
    const raw = group([lot(100, 120, '2026-05-01')], {
      ownerInbondPct: 10,
      ownerPcPct: 20,
      sellingPricePerBottle: 999,
    });
    const { ibPerBottle, pcPerBottle } = priceListPrice([
      stockPricingInput(raw),
    ]);

    expect(pcPerBottle).toBe(round2(round2(ibPerBottle) / 0.8));
    expect(pcPerBottle).toBe(pmShows(raw).sellPrice);
  });

  it('falls back to the stored selling price where no PC margin is set', () => {
    const raw = group([lot(100, 120, '2026-05-01')], {
      sellingPricePerBottle: 210,
    });

    expect(priceListPrice([stockPricingInput(raw)]).pcPerBottle).toBe(210);
  });

  it('a line margin beats the owner rate; a spirit reads its old margin', () => {
    const wine = group([lot(100, 100, '2026-05-01')], {
      b2bMarginPct: 25,
      ownerInbondPct: 10,
    });
    const spirit = group([lot(100, 100, '2026-05-01')], {
      category: 'Spirits',
      sellMarginPct: 30,
    });
    const wineWithSellMargin = group([lot(100, 100, '2026-05-01')], {
      sellMarginPct: 30,
    });

    expect(round2(priceListPrice([stockPricingInput(wine)]).ibPerBottle)).toBe(
      round2(102.5 / 0.75),
    );
    expect(
      round2(priceListPrice([stockPricingInput(spirit)]).ibPerBottle),
    ).toBe(round2(102.5 / 0.7));
    // On a wine the old spirit margin is ignored, as on the Pricing Manager
    expect(
      round2(priceListPrice([stockPricingInput(wineWithSellMargin)]).ibPerBottle),
    ).toBe(round2(102.5 / 0.9));
  });

  it("raises both prices to a live mandate's ask grossed up by 5%", () => {
    const raw = group([lot(100, 100, '2026-05-01')], { ownerPcPct: 10 });
    const { ibPerBottle, pcPerBottle } = priceListPrice(
      [stockPricingInput(raw)],
      '400',
    );

    expect(ibPerBottle).toBe(400 / 0.95);
    expect(pcPerBottle).toBe(400 / 0.95);

    // Below the cost-model price the ask changes nothing
    const low = priceListPrice([stockPricingInput(raw)], 50);
    expect(low.ibPerBottle).toBe(pmShows(raw).inBond);
  });

  it('prices a repack from the base wine it was cut from', () => {
    // A 1-pack has no invoice line of its own: lotShipmentCost stands the
    // 6-pack's line in, so the per-bottle cost and price are the case's
    const base = group([lot(150, 170, '2026-05-01', true)], {});
    const repack = group([lot(150, 170, '2026-08-01', false)], {});

    expect(priceListPrice([stockPricingInput(repack)]).ibPerBottle).toBe(
      priceListPrice([stockPricingInput(base)]).ibPerBottle,
    );

    // On a stand-in line a typed import price wins; on an own line it does not
    const typed = { importPricePerBottle: 140 };
    expect(
      stockPricingInput({ ...repack, ...typed }).importPricePerBottle,
    ).toBe(140);
    expect(stockPricingInput({ ...base, ...typed }).importPricePerBottle).toBe(
      150,
    );
  });

  it('has no price where there is no cost, and never a negative freight', () => {
    expect(
      priceListPrice([stockPricingInput(group([], {}))]).ibPerBottle,
    ).toBe(0);
    expect(
      stockPricingInput(group([lot(100, 90, '2026-05-01')], {})).systemLogistics,
    ).toBe(0);
  });

  it('matches the Pricing Manager row for row across fixtures', () => {
    const fixtures: StockPricingRaw[] = [
      group([lot(55, 70, '2026-01-01')], { ownerInbondPct: 18, ownerPcPct: 25 }),
      group([lot(1213, 1260, '2026-02-01')], { importPricePerBottle: 700 }),
      group([lot(40, 40, '2026-03-01', false)], {
        importPricePerBottle: 48,
        lineLogistics: 6,
        transferPricePerBottle: 1,
        pcMarginPct: 30,
      }),
      group([], { costOverridePerBottle: 12, isCraftCulture: 1 }),
    ];

    for (const raw of fixtures) {
      const pm = pmShows(raw);
      const list = priceListPrice([stockPricingInput(raw)]);

      expect(list.ibPerBottle).toBe(pm.inBond ?? 0);
      expect(list.pcPerBottle).toBe(pm.sellPrice ?? 0);
    }
  });
});

describe('inboundPricingInput', () => {
  it("prices unfreighted in-transit wine on the landed rule, not a flat estimate", () => {
    const partner = inboundPricingInput({
      importPricePerBottle: 100,
      allocatedFreight: 0,
      category: 'Wine',
    });
    const cc = inboundPricingInput({
      importPricePerBottle: 100,
      allocatedFreight: 0,
      category: 'Wine',
      isCraftCulture: 1,
    });
    const spirit = inboundPricingInput({
      importPricePerBottle: 100,
      allocatedFreight: 14,
      category: 'Spirits',
      isCraftCulture: 1,
    });

    // A partner's wine: no freight until it is allocated, $2.50 transfer, 10%
    expect(priceListPrice([partner]).ibPerBottle).toBe(round2(102.5 / 0.9));
    // C&C's wine: the $22.50 fallback, as once it lands
    expect(priceListPrice([cc]).ibPerBottle).toBe(round2(125 / 0.9));
    // A spirit never takes freight
    expect(priceListPrice([spirit]).ibPerBottle).toBe(round2(102.5 / 0.9));
  });

  it('uses the live shipment freight once it is allocated', () => {
    const line = inboundPricingInput({
      importPricePerBottle: 100,
      allocatedFreight: 14.2,
      category: 'Wine',
      isCraftCulture: 1,
    });

    expect(line.systemLogistics).toBe(14.2);
    expect(priceListPrice([line]).ibPerBottle).toBe(round2(116.7 / 0.9));
  });

  it('prices each shipment separately and keeps the lower', () => {
    const early = inboundPricingInput({
      importPricePerBottle: 100,
      allocatedFreight: 12,
      isZeroTransferOwner: 1,
    });
    const late = inboundPricingInput({
      importPricePerBottle: 90,
      allocatedFreight: 30,
      ownerInbondPct: 20,
    });

    expect(priceListPrice([early, late]).ibPerBottle).toBe(
      Math.min(round2(112 / 0.9), round2(122.5 / 0.8)),
    );
  });
});
