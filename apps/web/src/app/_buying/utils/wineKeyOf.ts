/**
 * The key two records of one wine share: LWIN7 and vintage
 *
 * A purchase line, a PCO item, a Zoho order line and a reorder line hold the
 * LWIN in different shapes (LWIN7, LWIN11, compact or dashed LWIN18) and
 * sometimes only one of them carries the vintage. The pack is deliberately
 * left out: a six bought fills a twelve ordered.
 *
 * @example
 *   wineKeyOf('1014525-2019-06-00750'); // '1014525|2019'
 *   wineKeyOf('1014525', 2019); // '1014525|2019'
 *   wineKeyOf('1014525', null); // '1014525|NV'
 *
 * @param lwin - The LWIN in any of its shapes
 * @param vintage - The vintage where the LWIN does not carry one
 * @returns The key, or null without an LWIN7
 */
const wineKeyOf = (lwin: string | null | undefined, vintage?: number | string | null) => {
  const digits = String(lwin ?? '').replace(/\D/g, '');
  if (digits.length < 7) return null;

  const fromLwin = digits.length >= 11 ? digits.slice(7, 11) : null;
  const given = vintage === null || vintage === undefined ? null : String(vintage).match(/\d{4}/)?.[0] ?? null;
  const year = [fromLwin, given].find((y) => y && y !== '0000' && y !== '1000') ?? null;

  return `${digits.slice(0, 7)}|${year ?? 'NV'}`;
};

export default wineKeyOf;
