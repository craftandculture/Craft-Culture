import { MIN_MARGIN, MIN_SCORE } from '@/app/_logistics/constants/lwinMatching';
import searchRegister from '@/app/_logistics/data/searchRegister';
import parseWineName from '@/app/_logistics/utils/parseWineName';
import isSameWine from '@/app/_winelabs/utils/isSameWine';

/**
 * Find the LWIN18 for a purchase line that came without one
 *
 * The register-only half of the shipment matcher (no Wine Labs call, so it is
 * free and fast enough to run while an invoice is dropped): a clear winner
 * only, filed under the LWIN7 our stock already uses for the same wine. A
 * line it cannot decide stays without an LWIN, and is matched on the shipment
 * later, where the full matcher and a person can look at it.
 *
 * @param line - The purchase line as the invoice wrote it
 * @param held - The wines already in stock (getHeldWineNames)
 * @returns The LWIN18, or null
 */
const matchLineLwin = async (
  line: { productName: string; producer?: string | null; vintage?: number | null; bottleSizeMl?: number; bottlesPerCase?: number | null; bottles: number },
  held: { lwin7: string; name: string }[],
) => {
  const parsed = parseWineName(line.productName);
  if (parsed.searchName.length < 3) return null;

  const producer = line.producer?.trim() ?? '';
  const withProducer =
    producer && !parsed.searchName.toLowerCase().includes(producer.toLowerCase())
      ? `${producer} ${parsed.searchName}`
      : parsed.searchName;

  const candidates = await searchRegister(parsed.searchName, withProducer, Boolean(producer));
  const best = candidates[0];
  if (!best) return null;

  const score = Number(best.score ?? 0);
  const margin = score - Number(candidates[1]?.score ?? 0);
  if (score < MIN_SCORE || margin < MIN_MARGIN) return null;

  const same = held.find((wine) => wine.lwin7 === best.lwin) ?? held.find((wine) => isSameWine(best.displayName, wine.name));
  const lwin7 = same?.lwin7 ?? best.lwin;
  const vintage = parsed.vintage ?? line.vintage ?? 0;
  const size = parsed.bottleSizeMl ?? line.bottleSizeMl ?? 750;
  const pack = line.bottlesPerCase ?? line.bottles;

  return [lwin7, String(vintage).padStart(4, '0'), String(Math.min(pack, 99)).padStart(2, '0'), String(size).padStart(5, '0')].join('-');
};

export default matchLineLwin;
