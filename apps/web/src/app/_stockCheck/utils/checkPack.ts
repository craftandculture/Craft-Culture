import describePackMismatch from '@/app/_wms/utils/describePackMismatch';
import planLedgerReconcile from '@/app/_wms/utils/planLedgerReconcile';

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

const DASHED = /^\d{7}-\d{4}-\d{2}-\d{5}$/;

/**
 * Pack and quantity: does each row hold what it says it holds?
 *
 * Fixes on its own only what changes no count of wine: exact duplicate rows
 * (same wine, bay, shipment, owner and hold) are merged, as
 * mergeDuplicateStockRows merges them, and reserved and available are put
 * back in line with the holds (findStockCounterDrift's rule) where the holds
 * fit on the shelf. A pack that disagrees with its LWIN, case labels that
 * disagree with the cases, ledger gaps that need a count, and holds larger
 * than the shelf go to review.
 *
 * @param inputs - The run's loaded data
 * @returns Findings for review and the safe fixes
 */
const checkPack = (inputs: StockCheckInputs): StockCheckOutcome => {
  const findings: StockCheckFinding[] = [];
  const fixes: StockCheckFix[] = [];
  const byId = new Map(inputs.stock.map((row) => [row.id, row]));

  // Exact duplicates: the grouping mergeDuplicateStockRows uses
  const groups = new Map<string, StockCheckStockRow[]>();
  for (const row of inputs.stock) {
    const key = [row.ownerId, row.lwin18, row.locationId, row.shipmentId ?? '', row.notForSale, row.pickOnly].join('|');
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  for (const rows of groups.values()) {
    if (rows.length < 2) continue;
    const sorted = [...rows].sort(
      (a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
    );
    const keep = sorted[0]!;
    const cases = sorted.reduce((sum, row) => sum + row.quantityCases, 0);

    fixes.push({
      checkKey: 'duplicate-rows',
      group: 'pack',
      targetTable: 'wms_stock',
      targetId: keep.id,
      stockId: keep.id,
      field: 'merge',
      before: JSON.stringify(sorted.map((row) => ({ id: row.id, cases: row.quantityCases, openBottles: row.openBottles }))),
      after: JSON.stringify({ id: keep.id, cases }),
      what: `${keep.productName} at ${keep.locationCode ?? '?'} (${keep.ownerName}): ${sorted.length} identical lines merged into one of ${cases} cases`,
    });
  }

  // Counters: repaired where the holds fit; a person decides where they do not
  for (const drift of inputs.counterDrift) {
    const row = byId.get(drift.stockId);
    if (!row) continue;

    if (drift.overHeld) {
      findings.push({
        checkKey: 'counter-over-held',
        group: 'pack',
        severity: 'red',
        recordKey: row.id,
        stockId: row.id,
        title: 'Holds promise more than the shelf has',
        what: `${drift.onShelf} on the shelf, ${drift.held} held for orders.`,
        advice: 'Decide which order goes short, then release that hold.',
        actions: [openInStockExplorer(row.lwin18)],
        context: rowContext(row),
        fingerprint: `${drift.onShelf}|${drift.held}`,
      });
      continue;
    }

    fixes.push({
      checkKey: 'counter-drift',
      group: 'pack',
      targetTable: 'wms_stock',
      targetId: row.id,
      stockId: row.id,
      field: 'counters',
      before: JSON.stringify({ reserved: drift.reservedBefore, available: drift.availableBefore }),
      after: JSON.stringify({ reserved: drift.reservedAfter, available: drift.availableAfter }),
      what: `${row.productName} at ${row.locationCode ?? '?'}: reserved ${drift.reservedBefore} → ${drift.reservedAfter}, available ${drift.availableBefore} → ${drift.availableAfter} (${drift.held} held)`,
    });
  }

  // Pack against the LWIN's own digits (the Pack mismatches rule)
  for (const row of inputs.stock) {
    if (!isOnHand(row) || !DASHED.test(row.lwin18)) continue;
    const lwinPack = Number(row.lwin18.slice(13, 15));
    const lwinSizeMl = Number(row.lwin18.slice(16, 21));
    const lwinVintage = Number(row.lwin18.slice(8, 12));
    const result = describePackMismatch({ ...row, lwinPack, lwinSizeMl, lwinVintage });
    if (!result.differs.length) continue;

    const packDiffers = !!row.caseConfig && row.caseConfig !== lwinPack;
    findings.push({
      checkKey: 'pack-vs-lwin',
      group: 'pack',
      severity: 'red',
      recordKey: row.id,
      stockId: row.id,
      title: 'Pack disagrees with the LWIN',
      what:
        `${result.differs.join('; ')}.` +
        (result.bottlesByRow !== result.bottlesByLwin
          ? ` ${result.bottlesByRow} bottles by the row, ${result.bottlesByLwin} by the LWIN.`
          : ''),
      advice: packDiffers ? 'Check the case on the shelf.' : 'Check the label, then correct the line.',
      actions: packDiffers
        ? [
            {
              kind: 'fixPack',
              stockId: row.id,
              caseConfig: lwinPack,
              label: `It's ${lwinPack}× → Fix pack`,
              reason: `Stock check: row said ${row.caseConfig}, bay holds ${lwinPack} to a case`,
            },
            {
              kind: 'fixPack',
              stockId: row.id,
              caseConfig: row.caseConfig!,
              label: `It's ${row.caseConfig}× → Correct the LWIN`,
              reason: `Stock check: LWIN said ${lwinPack}, bay holds ${row.caseConfig} to a case`,
            },
            openInStockExplorer(row.lwin18),
          ]
        : [openInStockExplorer(row.lwin18)],
      context: rowContext(row),
      fingerprint: `${row.lwin18}|${row.caseConfig ?? ''}|${row.bottleSize ?? ''}|${row.vintage ?? ''}`,
    });
  }

  // Sealed case labels in a bay against the sealed cases on hand there
  const bayCases = new Map<string, { rows: StockCheckStockRow[]; cases: number }>();
  for (const row of inputs.stock) {
    if (row.locationType === 'consignment') continue;
    const key = `${row.lwin18}@${row.locationId}`;
    const entry = bayCases.get(key) ?? { rows: [], cases: 0 };
    entry.rows.push(row);
    entry.cases += row.quantityCases;
    bayCases.set(key, entry);
  }

  // Cases and loose bottles of each wine anywhere in our own building
  const inBuilding = new Map<string, number>();
  for (const row of inputs.stock) {
    if (!isOnHand(row)) continue;
    inBuilding.set(row.lwin18, (inBuilding.get(row.lwin18) ?? 0) + row.quantityCases + row.openBottles);
  }

  for (const label of inputs.labelCounts) {
    if (label.active <= 0) continue;
    const key = `${label.lwin18}@${label.locationId}`;
    const held = bayCases.get(key);
    const onHand = held?.cases ?? 0;
    if (onHand === label.active || !held) continue;

    const first = held.rows[0]!;
    const looseInBay = held.rows.reduce((sum, row) => sum + row.openBottles, 0);

    // The wine has left the building entirely: its labels are leftovers, and
    // retiring them changes no count of wine (undo puts them back)
    if (onHand === 0 && looseInBay === 0 && !inBuilding.get(label.lwin18) && label.labelIds.length) {
      fixes.push({
        checkKey: 'labels-stale',
        group: 'pack',
        targetTable: 'wms_case_labels',
        targetId: label.labelIds[0]!,
        stockId: first.id,
        field: 'retire_labels',
        before: JSON.stringify(label.labelIds),
        after: null,
        what: `${first.productName} at ${first.locationCode ?? '?'}: ${label.labelIds.length} case label${label.labelIds.length === 1 ? '' : 's'} retired (none of this wine is left in the building)`,
      });
      continue;
    }

    findings.push({
      checkKey: 'labels-vs-cases',
      group: 'pack',
      severity: 'amber',
      recordKey: key,
      stockId: first.id,
      title: 'Case labels and cases on hand disagree',
      what: `${label.active} active case label${label.active === 1 ? '' : 's'} in this bay, but ${onHand} case${onHand === 1 ? '' : 's'} on the stock line.`,
      advice: 'Count the cases in the bay. Then adjust the stock, or retire the labels that left.',
      actions: [openInStockExplorer(label.lwin18)],
      context: { ...rowContext(first), cases: onHand },
      fingerprint: `${label.active}|${onHand}`,
    });
  }

  // Ledger says more than the shelf: only a count can tell which is right
  const stockByLwin = new Map<string, StockCheckStockRow>();
  for (const row of inputs.stock) if (!stockByLwin.has(row.lwin18)) stockByLwin.set(row.lwin18, row);

  for (const diff of planLedgerReconcile(inputs.ledgerDiffs).needsCount) {
    const row = stockByLwin.get(diff.lwin18);
    findings.push({
      checkKey: 'ledger-needs-count',
      group: 'pack',
      severity: 'amber',
      recordKey: diff.lwin18,
      stockId: row?.id ?? null,
      title: 'Ledger needs a count',
      what: `The movements account for ${Math.abs(diff.diff)} more case${Math.abs(diff.diff) === 1 ? '' : 's'} than the shelf holds.`,
      advice: 'Count this wine. If it left unrecorded, take it out of stock with the reason.',
      actions: [openInStockExplorer(diff.lwin18)],
      context: row
        ? rowContext(row)
        : { productName: diff.productName, lwin18: diff.lwin18 },
      fingerprint: String(diff.diff),
    });
  }

  return { findings, fixes };
};

export default checkPack;
