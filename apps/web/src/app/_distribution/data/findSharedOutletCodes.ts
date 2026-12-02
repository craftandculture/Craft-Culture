import { client } from '@/database/client';

import getWineAliases from './getWineAliases';
import canonicalWineCode from '../utils/canonicalWineCode';
import scoreWineMatch from '../utils/scoreWineMatch';
import tableReady from '../utils/tableReady';
import wineKey from '../utils/wineKey';

const squash = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** A name this close to a line on the named invoice is that line */
const ON_INVOICE = 0.5;

export interface SharedOutletCode {
  outletCode: string;
  /** Each wine of ours the code has pointed at, and where that was seen */
  wines: { key: string; name: string; seenIn: string }[];
}

/**
 * City Drinks codes that point at more than one wine of ours
 *
 * City Drinks sometimes file two of our wines under one code of theirs:
 * CDR0501384023 holds Dehours Brisefer and Dehours Maisoncelle, which we
 * invoice as two wines at two prices. Every sale on the code is then matched
 * to one of them, and the other's bottles are priced from the wrong lines
 * (Sophie, 2 Dec 2026). Names are too close to judge it by (Montille's two
 * Bourgogne Blancs score higher than the Dehours pair), so the code's own
 * history is read instead: the code each day's feed published beside it, the
 * person's link, and the Codes tab's invoice lines. More than one wine among
 * them is flagged for a person to split.
 *
 * @example
 *   const shared = await findSharedOutletCodes(outletId, ['CDR0501384023']);
 *
 * @param outletId - The outlet
 * @param outletCodes - The codes to check, as City Drinks print them
 * @returns The codes that point at two or more of our wines
 */
const findSharedOutletCodes = async (outletId: string, outletCodes: string[]) => {
  const codes = [...new Set(outletCodes.map(squash).filter(Boolean))];

  if (codes.length === 0) return [];

  /*
    One wine under two of our codes is still one wine: a merged code, or a
    Crurated W code and the LWIN the warehouse holds it under.
  */
  const aliases = await getWineAliases(outletId);
  const wToLwin = await client<{ wCode: string; lwin: string }[]>`
    SELECT DISTINCT UPPER(REGEXP_REPLACE(supplier_sku, '[^A-Za-z0-9]', '', 'g')) AS "wCode",
           UPPER(REGEXP_REPLACE(lwin18, '[^A-Za-z0-9]', '', 'g')) AS lwin
    FROM wms_stock
    WHERE NULLIF(TRIM(supplier_sku), '') IS NOT NULL AND NULLIF(TRIM(lwin18), '') IS NOT NULL
  `;
  const lwinOfW = new Map(wToLwin.map((row) => [row.wCode, row.lwin]));
  const keyOf = (code: string) => {
    const folded = squash(code);
    const viaW = /^W\d+/.test(folded) ? lwinOfW.get(folded.replace(/CON$/, '')) : undefined;

    return wineKey(canonicalWineCode(viaW ?? code, aliases).code ?? viaW ?? code);
  };

  const found = new Map<string, Map<string, { name: string; seenIn: string }>>();
  const note = (code: string, key: string, name: string, seenIn: string) => {
    if (!key) return;

    const wines = found.get(code) ?? new Map<string, { name: string; seenIn: string }>();

    if (!wines.has(key)) wines.set(key, { name, seenIn });
    found.set(code, wines);
  };

  /* Every code their feed has ever published beside theirs */
  const fed = await client<{ outletCode: string; ourCode: string; productName: string | null }[]>`
    SELECT DISTINCT UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) AS "outletCode",
           UPPER(REGEXP_REPLACE(COALESCE(lwin18, our_code), '[^A-Za-z0-9]', '', 'g')) AS "ourCode",
           MAX(product_name) AS "productName"
    FROM cons_snapshots
    WHERE outlet_id = ${outletId}
      AND UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) = ANY(${codes}::text[])
      AND NULLIF(COALESCE(lwin18, our_code), '') IS NOT NULL
    GROUP BY 1, 2
  `;

  /* What our side calls each code it has invoiced, for the names */
  const ours = await client<{ code: string; productName: string; docRef: string | null }[]>`
    SELECT DISTINCT UPPER(REGEXP_REPLACE(m.lwin18, '[^A-Za-z0-9]', '', 'g')) AS code,
           m.product_name AS "productName", m.doc_ref AS "docRef"
    FROM cons_movements m
    JOIN cons_arrangements a ON a.id = m.arrangement_id
    WHERE a.outlet_id = ${outletId} AND m.kind = 'out' AND m.lwin18 IS NOT NULL
  `;
  const nameOfKey = new Map<string, string>();

  for (const row of ours) {
    const key = keyOf(row.code);

    if (!nameOfKey.has(key)) nameOfKey.set(key, row.productName);
  }

  /*
    Only their codes that are ours: a LWIN, or a W code we have invoiced.
    Labels they invented (CCW76) are their filing, not a second wine.
  */
  for (const row of fed) {
    const key = keyOf(row.ourCode);
    const isLwin = /^\d{11,}$/.test(row.ourCode);

    if (!isLwin && !nameOfKey.has(key)) continue;

    note(row.outletCode, key, nameOfKey.get(key) ?? row.productName ?? row.ourCode, 'their feed');
  }

  /* The person's link */
  if (await tableReady('cons_code_links')) {
    const links = await client<{ outletCode: string; lwin18: string; ourProductName: string | null }[]>`
      SELECT UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) AS "outletCode",
             lwin18, our_product_name AS "ourProductName"
      FROM cons_code_links
      WHERE outlet_id = ${outletId}
        AND UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) = ANY(${codes}::text[])
        AND lwin18 <> 'NOT-OURS'
    `;

    for (const row of links) {
      const key = keyOf(row.lwin18);

      note(row.outletCode, key, nameOfKey.get(key) ?? row.ourProductName ?? row.lwin18, 'linked by hand');
    }
  }

  /* The Codes tab: the invoice it names, and the line on it with that wine */
  if (await tableReady('cons_outlet_codes')) {
    const register = await client<{ outletCode: string; docRef: string | null; wineName: string }[]>`
      SELECT UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) AS "outletCode",
             doc_ref AS "docRef", wine_name AS "wineName"
      FROM cons_outlet_codes
      WHERE outlet_id = ${outletId}
        AND UPPER(REGEXP_REPLACE(outlet_code, '[^A-Za-z0-9]', '', 'g')) = ANY(${codes}::text[])
    `;

    for (const row of register) {
      if (!row.docRef) continue;

      const best = ours
        .filter((line) => line.docRef === row.docRef)
        .map((line) => ({ line, score: scoreWineMatch(line.productName, row.wineName).score }))
        .filter((hit) => hit.score >= ON_INVOICE)
        .sort((a, b) => b.score - a.score)[0];

      if (best) {
        note(row.outletCode, keyOf(best.line.code), best.line.productName, `Codes tab (${row.docRef})`);
      }
    }
  }

  return [...found.entries()]
    .filter(([, wines]) => wines.size > 1)
    .map(([outletCode, wines]): SharedOutletCode => ({
      outletCode,
      wines: [...wines.entries()].map(([key, wine]) => ({ key, ...wine })),
    }));
};

export default findSharedOutletCodes;
