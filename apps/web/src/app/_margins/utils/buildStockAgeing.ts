import { lwinPakKeyOf } from '@/app/_wms/utils/lwinPakKey';

/** One stock row on the shelf */
export interface AgeingStockRow {
  ownerId: string | null;
  ownerName: string;
  lwin18: string;
  productName: string;
  bottles: number;
  /** When it came in: received date, else when the row was booked */
  since: Date;
  /** Held for its owner, not offered for sale */
  notForSale: boolean;
}

/** Bottles that left for an owner in the last 90 days (picks) */
export interface AgeingPickRow {
  ownerId: string | null;
  bottles: number;
}

export type AgeBucket = 'd0_90' | 'd90_180' | 'd180';

export interface OwnerAgeing {
  ownerId: string | null;
  ownerName: string;
  buckets: Record<AgeBucket, { bottles: number; valueUsd: number }>;
  bottles: number;
  valueUsd: number;
  /** Bottles whose wine has no landed cost (not in valueUsd) */
  noCostBottles: number;
  /** Bottles picked out in the last 90 days */
  sold90: number;
  /** Picked ÷ (picked + on the shelf) over 90 days; null with neither */
  sellThrough: number | null;
}

const DAY = 24 * 60 * 60 * 1000;

export const bucketOf = (since: Date, now: Date): AgeBucket => {
  const days = (now.getTime() - since.getTime()) / DAY;
  return days < 90 ? 'd0_90' : days < 180 ? 'd90_180' : 'd180';
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Stock age and sell-through per owner, and the oldest wine for sale
 *
 * Bottles and landed value fall into 0–90, 90–180 and 180+ days since each
 * row came in. Sell-through is the bottles picked for the owner in the last
 * 90 days over those plus what is still on the shelf. The oldest list is wine
 * offered for sale (not a member's stored cellar) 180+ days old, largest value
 * first: the stock that needs a decision.
 *
 * @example
 *   const ageing = buildStockAgeing(rows, picks, landed, new Date());
 *   ageing.owners[0].buckets.d180.bottles; // 120
 *
 * @param rows - Stock on the shelf
 * @param picks - Bottles picked per owner in the last 90 days
 * @param landed - Landed cost per bottle by pack-agnostic key
 * @param now - The moment to age from
 * @returns Per owner, largest value first, and the oldest wine for sale
 */
const buildStockAgeing = (
  rows: AgeingStockRow[],
  picks: AgeingPickRow[],
  landed: Map<string, number>,
  now: Date,
) => {
  const owners = new Map<string, OwnerAgeing>();
  const keyOf = (ownerId: string | null) => ownerId ?? 'none';
  const ensure = (ownerId: string | null, ownerName: string) => {
    const key = keyOf(ownerId);
    const found = owners.get(key);
    if (found) return found;
    const created: OwnerAgeing = {
      ownerId,
      ownerName,
      buckets: {
        d0_90: { bottles: 0, valueUsd: 0 },
        d90_180: { bottles: 0, valueUsd: 0 },
        d180: { bottles: 0, valueUsd: 0 },
      },
      bottles: 0,
      valueUsd: 0,
      noCostBottles: 0,
      sold90: 0,
      sellThrough: null,
    };
    owners.set(key, created);
    return created;
  };

  const oldest = new Map<string, { lwin18: string; productName: string; ownerName: string; bottles: number; valueUsd: number; days: number }>();

  for (const row of rows) {
    if (!(row.bottles > 0)) continue;
    const owner = ensure(row.ownerId, row.ownerName);
    const perBottle = landed.get(lwinPakKeyOf(row.lwin18));
    const value = perBottle != null ? perBottle * row.bottles : 0;
    const bucket = bucketOf(row.since, now);

    owner.buckets[bucket].bottles += row.bottles;
    owner.buckets[bucket].valueUsd += value;
    owner.bottles += row.bottles;
    owner.valueUsd += value;
    if (perBottle == null) owner.noCostBottles += row.bottles;

    if (bucket === 'd180' && !row.notForSale) {
      const key = `${keyOf(row.ownerId)}|${row.lwin18}`;
      const days = Math.floor((now.getTime() - row.since.getTime()) / DAY);
      const seen = oldest.get(key);
      oldest.set(key, {
        lwin18: row.lwin18,
        productName: row.productName,
        ownerName: row.ownerName,
        bottles: (seen?.bottles ?? 0) + row.bottles,
        valueUsd: (seen?.valueUsd ?? 0) + value,
        days: Math.max(seen?.days ?? 0, days),
      });
    }
  }

  for (const pick of picks) {
    const owner = owners.get(keyOf(pick.ownerId));
    // an owner with nothing left still sold: show them
    const target = owner ?? (pick.ownerId ? ensure(pick.ownerId, 'Owner with no stock left') : null);
    if (target) target.sold90 += Math.max(0, pick.bottles);
  }

  const list = [...owners.values()].map((owner) => ({
    ...owner,
    valueUsd: round2(owner.valueUsd),
    buckets: {
      d0_90: { ...owner.buckets.d0_90, valueUsd: round2(owner.buckets.d0_90.valueUsd) },
      d90_180: { ...owner.buckets.d90_180, valueUsd: round2(owner.buckets.d90_180.valueUsd) },
      d180: { ...owner.buckets.d180, valueUsd: round2(owner.buckets.d180.valueUsd) },
    },
    sellThrough: owner.sold90 + owner.bottles > 0 ? owner.sold90 / (owner.sold90 + owner.bottles) : null,
  }));

  return {
    owners: list.sort((a, b) => b.valueUsd - a.valueUsd || b.bottles - a.bottles),
    oldestForSale: [...oldest.values()]
      .map((row) => ({ ...row, valueUsd: round2(row.valueUsd) }))
      .sort((a, b) => b.valueUsd - a.valueUsd || b.days - a.days)
      .slice(0, 25),
  };
};

export default buildStockAgeing;
