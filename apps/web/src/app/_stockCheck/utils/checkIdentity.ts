import scoreWineMatch from '@/app/_distribution/utils/scoreWineMatch';
import wineKey from '@/app/_distribution/utils/wineKey';
import normalizeLwin18 from '@/app/_lwin/utils/normalizeLwin18';

import isBlank from './isBlank';
import isOnHand from './isOnHand';
import openInStockExplorer from './openInStockExplorer';
import rowContext from './rowContext';
import type {
  StockCheckFinding,
  StockCheckFix,
  StockCheckInputs,
  StockCheckOutcome,
  StockCheckStockRow,
} from '../types/StockCheck';

/** Below this, a stock name and its LWIN's name share too little to be one wine */
const NAME_MATCH_FLOOR = 0.2;

/** Our own codes for wines Liv-ex does not know start here */
const FIRST_INTERNAL_LWIN7 = 9000001;

const DASHED = /^\d{7}-\d{4}-\d{2}-\d{5}$/;

/** Producer names compared without case, accents or punctuation */
const producerKey = (value: string) =>
  wineKey(value.normalize('NFD').replace(/[̀-ͯ]/g, ''));

const isInternal = (lwin18: string) => {
  const lwin7 = Number(lwin18.slice(0, 7));
  return /^\d{7}/.test(lwin18) && lwin7 >= FIRST_INTERNAL_LWIN7;
};

/**
 * Wine identity: is each stock row the wine its LWIN says?
 *
 * Fixes on its own only what is formatting or a blank the LWIN record can
 * fill: a blank producer is taken from
 * the LWIN record (the backfillStockDetails rule), and a blank region or
 * country on the product record from the same place. A name that disagrees
 * with the LWIN, several producer spellings, internal codes with no details
 * a missing vintage and a raw 18-digit LWIN (re-keying moves case labels and
 * pricing, so a person does it with Fix pack) go to review.
 *
 * @param inputs - The run's loaded data
 * @returns Findings for review and the safe fixes
 */
const checkIdentity = (inputs: StockCheckInputs): StockCheckOutcome => {
  const findings: StockCheckFinding[] = [];
  const fixes: StockCheckFix[] = [];
  const lwin = new Map(inputs.lwinWines.map((w) => [w.lwin7, w]));
  const onHand = inputs.stock.filter(isOnHand);

  // Raw 18-digit LWINs: always for review; a dashed twin in the bay needs a merge
  const parcelKey = (row: StockCheckStockRow, code: string) =>
    `${code}|${row.locationId}|${row.shipmentId ?? ''}|${row.ownerId}`;
  const parcels = new Set(inputs.stock.map((row) => parcelKey(row, row.lwin18)));

  for (const row of onHand) {
    const dashed = normalizeLwin18(row.lwin18);
    if (!dashed || dashed === row.lwin18 || !DASHED.test(dashed)) continue;

    if (parcels.has(parcelKey(row, dashed))) {
      findings.push({
        checkKey: 'raw-lwin-clash',
        group: 'identity',
        severity: 'amber',
        recordKey: row.id,
        stockId: row.id,
        title: 'Raw LWIN with a dashed twin in the same bay',
        what: `Recorded as ${row.lwin18}; the same wine is already held as ${dashed} in this bay for the same owner and shipment.`,
        advice: 'Merge the two lines in Stock Explorer, then the raw code goes.',
        actions: [openInStockExplorer(row.lwin18)],
        context: rowContext(row),
        fingerprint: `${row.lwin18}|${row.quantityCases}`,
      });
      continue;
    }

    // Never re-keyed automatically: case labels and pricing rows still carry
    // the raw code, so the recode goes through Fix pack, which reissues them
    findings.push({
      checkKey: 'raw-lwin',
      group: 'identity',
      severity: 'amber',
      recordKey: row.id,
      stockId: row.id,
      title: 'LWIN recorded without dashes',
      what: `Recorded as ${row.lwin18}; the dashed form is ${dashed}.`,
      advice: 'Re-key it with Fix pack in Stock Explorer, so the case labels are reissued with it.',
      actions: [openInStockExplorer(row.lwin18)],
      context: rowContext(row),
      fingerprint: `${row.lwin18}|${row.quantityCases}`,
    });
  }

  // Blank producer the LWIN record can answer (backfillStockDetails' rule)
  for (const row of onHand) {
    if (!isBlank(row.producer)) continue;
    const wine = lwin.get(row.lwin18.slice(0, 7));
    if (!wine || (isBlank(wine.producerName) && isBlank(wine.producerTitle))) continue;

    const producer = `${wine.producerTitle ?? ''} ${wine.producerName ?? ''}`.trim();

    fixes.push({
      checkKey: 'producer-blank',
      group: 'identity',
      targetTable: 'wms_stock',
      targetId: row.id,
      stockId: row.id,
      field: 'producer',
      before: row.producer,
      after: producer,
      what: `${row.productName}: producer set to ${producer} from the LWIN record`,
    });
  }

  // Blank region or country on the product record, from the LWIN record
  const heldLwins = new Set(onHand.map((row) => row.lwin18));
  for (const product of inputs.products) {
    if (!heldLwins.has(product.lwin18)) continue;
    const wine = lwin.get(product.lwin18.slice(0, 7));
    if (!wine) continue;

    for (const field of ['region', 'country'] as const) {
      const value = wine[field];
      if (!isBlank(product[field]) || isBlank(value)) continue;

      fixes.push({
        checkKey: 'product-details-blank',
        group: 'identity',
        targetTable: 'products',
        targetId: product.id,
        stockId: null,
        field,
        before: product[field],
        after: value!.trim(),
        what: `${wine.displayName} (${product.lwin18}): ${field} set to ${value!.trim()} from the LWIN record`,
      });
    }
  }

  // One finding per wine for the rest: the first row stands for the wine
  const byLwin = new Map<string, StockCheckStockRow[]>();
  for (const row of onHand) {
    byLwin.set(row.lwin18, [...(byLwin.get(row.lwin18) ?? []), row]);
  }
  const products = new Map(inputs.products.map((p) => [p.lwin18, p]));

  for (const [code, rows] of byLwin) {
    const first = rows[0]!;
    const cases = rows.reduce((sum, row) => sum + row.quantityCases, 0);
    const context = { ...rowContext(first), cases, locationCode: rows.length > 1 ? `${rows.length} bays` : first.locationCode };
    const wine = lwin.get(code.slice(0, 7));

    if (DASHED.test(code) && wine && !isInternal(code)) {
      const match = scoreWineMatch(first.productName, wine.displayName);
      if (match.score < NAME_MATCH_FLOOR) {
        findings.push({
          checkKey: 'name-vs-lwin',
          group: 'identity',
          severity: 'red',
          recordKey: code,
          stockId: first.id,
          title: 'Name disagrees with the LWIN',
          what: `Stock calls it "${first.productName}"; LWIN ${code.slice(0, 7)} is "${wine.displayName}".`,
          advice: 'Check the label. If the LWIN is wrong, correct it with Fix pack (change wine); if the name is wrong, rename it.',
          actions: [openInStockExplorer(code)],
          context,
          fingerprint: `${first.productName}|${wine.displayName}`,
        });
      }
    }

    if (isInternal(code)) {
      const product = products.get(code);
      const missing = [
        isBlank(first.producer) ? 'producer' : null,
        isBlank(product?.region) ? 'region' : null,
        isBlank(product?.country) ? 'country' : null,
      ].filter((m): m is string => !!m);

      if (missing.length) {
        findings.push({
          checkKey: 'internal-code-no-details',
          group: 'identity',
          severity: 'amber',
          recordKey: code,
          stockId: first.id,
          title: 'Internal code with no details',
          what: `Our own code ${code} has no ${missing.join(', ')}, so price lists and quotes show it bare.`,
          advice: 'Set the region and country (and the producer in Stock Explorer).',
          actions: [{ kind: 'setWineDetails', lwin18: code }, openInStockExplorer(code)],
          context,
          fingerprint: missing.join(','),
        });
      }
    }

    // Only LWIN-shaped codes: a supplier reference or spirit code has no vintage to read
    const vintageDigits = DASHED.test(code) ? code.slice(8, 12) : null;
    const isWine = !first.category || first.category === 'Wine';
    if (vintageDigits && isWine && first.vintage == null && vintageDigits !== '1000') {
      findings.push({
        checkKey: 'missing-vintage',
        group: 'identity',
        severity: 'info',
        recordKey: code,
        stockId: first.id,
        title: 'Wine with no vintage',
        what: `No vintage on the stock line; its LWIN says ${vintageDigits}.`,
        advice: 'Set the vintage (Fix pack → change vintage), or confirm it is non-vintage.',
        actions: [openInStockExplorer(code)],
        context,
        fingerprint: `${code}|${first.vintage ?? ''}`,
      });
    }
  }

  // Producer spellings: one LWIN7 held under several producer names
  const spellings = new Map<string, { rows: StockCheckStockRow[]; names: Map<string, string> }>();
  for (const row of onHand) {
    if (isBlank(row.producer) || !/^\d{7}/.test(row.lwin18)) continue;
    const lwin7 = row.lwin18.slice(0, 7);
    const entry = spellings.get(lwin7) ?? { rows: [], names: new Map<string, string>() };
    entry.rows.push(row);
    entry.names.set(producerKey(row.producer!), row.producer!.trim());
    spellings.set(lwin7, entry);
  }

  for (const [lwin7, { rows, names }] of spellings) {
    if (names.size < 2) continue;
    const list = [...names.values()].sort();
    findings.push({
      checkKey: 'producer-spellings',
      group: 'identity',
      severity: 'info',
      recordKey: lwin7,
      stockId: rows[0]!.id,
      title: 'One wine, several producer spellings',
      what: `LWIN ${lwin7} is held under ${list.map((n) => `"${n}"`).join(' and ')}.`,
      advice: 'Pick one spelling and rename the others, so lists and quotes group them.',
      actions: [openInStockExplorer(lwin7)],
      context: { ...rowContext(rows[0]!), locationCode: null, ownerName: null, cases: rows.reduce((s, r) => s + r.quantityCases, 0) },
      fingerprint: list.join('|'),
    });
  }

  return { findings, fixes };
};

export default checkIdentity;
