import boeFromSameWine from './boeFromSameWine';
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

/**
 * Re-export BOE: does every line on hand carry its customs record?
 *
 * Fixes on its own a blank BOE whose shipment has one (backfillStockDetails'
 * rule), else one the same owner's other pack of the same wine carries: a
 * split or repacked case is the wine that came in under that BOE. A line with no shipment is a card of its own; lines whose shipment
 * itself has no BOE are one card per shipment, since entering it there fills
 * every line on the next run. Repacked lines are left to the repack check.
 *
 * @param inputs - The run's loaded data
 * @param repackTargets - Lines made by a repack, which checkRepacks handles
 * @returns Findings for review and the safe fixes
 */
const checkBoe = (inputs: StockCheckInputs, repackTargets: Set<string>): StockCheckOutcome => {
  const findings: StockCheckFinding[] = [];
  const fixes: StockCheckFix[] = [];
  const shipments = new Map(inputs.shipments.map((s) => [s.id, s]));
  const blankShipments = new Map<string, StockCheckStockRow[]>();
  const sameWine = boeFromSameWine(inputs.stock);

  for (const row of inputs.stock) {
    if (!isOnHand(row) || !isBlank(row.reExportBoeNumber) || repackTargets.has(row.id)) continue;
    const shipment = row.shipmentId ? shipments.get(row.shipmentId) : undefined;

    if (shipment && !isBlank(shipment.reExportBoeNumber)) {
      const boe = shipment.reExportBoeNumber!.trim();
      fixes.push({
        checkKey: 'boe-from-shipment',
        group: 'boe',
        targetTable: 'wms_stock',
        targetId: row.id,
        stockId: row.id,
        field: 're_export_boe_number',
        before: row.reExportBoeNumber,
        after: boe,
        what: `${row.productName} at ${row.locationCode ?? '?'}: BOE ${boe} copied from shipment ${shipment.shipmentNumber ?? ''}`.trim(),
      });
      continue;
    }

    const sibling = sameWine(row);
    if (sibling) {
      fixes.push({
        checkKey: 'boe-from-same-wine',
        group: 'boe',
        targetTable: 'wms_stock',
        targetId: row.id,
        stockId: row.id,
        field: 're_export_boe_number',
        before: row.reExportBoeNumber,
        after: sibling.boe,
        what: `${row.productName} at ${row.locationCode ?? '?'}: BOE ${sibling.boe} copied from ${sibling.from}, the same wine in another pack`,
      });
      continue;
    }

    if (shipment) {
      blankShipments.set(shipment.id, [...(blankShipments.get(shipment.id) ?? []), row]);
      continue;
    }

    findings.push({
      checkKey: 'boe-no-shipment',
      group: 'boe',
      severity: 'amber',
      recordKey: row.id,
      stockId: row.id,
      title: 'No BOE and no shipment',
      what: 'This line has no re-export BOE and is not linked to a shipment to copy one from.',
      advice: 'Enter the BOE from the paperwork.',
      actions: [{ kind: 'setBoe', stockId: row.id }, openInStockExplorer(row.lwin18)],
      context: rowContext(row),
      fingerprint: `${row.reExportBoeNumber ?? ''}`,
    });
  }

  for (const [shipmentId, rows] of blankShipments) {
    const shipment = shipments.get(shipmentId)!;
    findings.push({
      checkKey: 'boe-shipment-blank',
      group: 'boe',
      severity: 'amber',
      recordKey: shipmentId,
      stockId: null,
      title: 'Shipment has no re-export BOE',
      what: `${rows.length} line${rows.length === 1 ? '' : 's'} on hand from ${shipment.shipmentNumber ?? 'this shipment'} have no BOE, and nor does the shipment.`,
      advice: 'Enter the BOE on the shipment; the lines take it on the next run.',
      actions: [{ kind: 'link', href: `/platform/admin/logistics/${shipmentId}`, label: 'Open the shipment' }],
      context: { productName: shipment.shipmentNumber, cases: rows.reduce((s, r) => s + r.quantityCases, 0) },
      fingerprint: String(rows.length),
    });
  }

  return { findings, fixes };
};

export default checkBoe;
