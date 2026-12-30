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
} from '../types/StockCheck';

/**
 * Repacks: did each repacked line keep its paperwork?
 *
 * A repack copies the source line's BOE and lot, so a split case inherits
 * nothing where the original carried nothing. Fixes on its own a blank BOE
 * from the source line, the shipment, or another pack of the same wine the
 * owner holds, and a blank lot from
 * the source line. A repacked line still with no BOE goes to review. Photos
 * are optional, so repacks with none are one count for information.
 *
 * @param inputs - The run's loaded data
 * @returns Findings for review, the safe fixes, and the repacked line ids
 */
const checkRepacks = (inputs: StockCheckInputs): StockCheckOutcome & { targetIds: Set<string> } => {
  const findings: StockCheckFinding[] = [];
  const fixes: StockCheckFix[] = [];
  const stock = new Map(inputs.stock.map((row) => [row.id, row]));
  const shipments = new Map(inputs.shipments.map((s) => [s.id, s]));
  const targetIds = new Set<string>();
  const sameWine = boeFromSameWine(inputs.stock);

  for (const repack of inputs.repacks) {
    if (repack.reversed) continue;
    const source = repack.sourceStockId ? stock.get(repack.sourceStockId) : undefined;

    for (const targetId of repack.targetStockIds) {
      const target = stock.get(targetId);
      if (!target || !isOnHand(target)) continue;
      targetIds.add(target.id);

      if (isBlank(target.reExportBoeNumber)) {
        const shipment = target.shipmentId ? shipments.get(target.shipmentId) : undefined;
        const fromSource = !isBlank(source?.reExportBoeNumber) ? source!.reExportBoeNumber!.trim() : null;
        const fromShipment = !isBlank(shipment?.reExportBoeNumber) ? shipment!.reExportBoeNumber!.trim() : null;
        // The original line may be gone (repacked in full): any pack of the same wine will do
        const fromSameWine = sameWine(target)?.boe ?? null;
        const boe = fromSource ?? fromShipment ?? fromSameWine;

        if (boe) {
          fixes.push({
            checkKey: 'repack-inherit',
            group: 'repack',
            targetTable: 'wms_stock',
            targetId: target.id,
            stockId: target.id,
            field: 're_export_boe_number',
            before: target.reExportBoeNumber,
            after: boe,
            what: `${target.productName} (${repack.repackNumber}): BOE ${boe} copied from the ${fromSource ? 'line it was repacked from' : fromShipment ? 'shipment' : 'same wine in another pack'}`,
          });
        } else {
          findings.push({
            checkKey: 'repack-no-boe',
            group: 'repack',
            severity: 'amber',
            recordKey: target.id,
            stockId: target.id,
            title: 'Repack with no BOE',
            what: `Repacked in ${repack.repackNumber}; neither the original line nor the shipment has a re-export BOE to copy.`,
            advice: 'Enter the BOE from the paperwork.',
            actions: [{ kind: 'setBoe', stockId: target.id }, openInStockExplorer(target.lwin18)],
            context: rowContext(target),
            fingerprint: `${target.reExportBoeNumber ?? ''}|${target.shipmentId ?? ''}`,
          });
        }
      }

      if (isBlank(target.lotNumber) && !isBlank(source?.lotNumber)) {
        fixes.push({
          checkKey: 'repack-inherit',
          group: 'repack',
          targetTable: 'wms_stock',
          targetId: target.id,
          stockId: target.id,
          field: 'lot_number',
          before: target.lotNumber,
          after: source!.lotNumber!.trim(),
          what: `${target.productName} (${repack.repackNumber}): lot ${source!.lotNumber!.trim()} copied from the line it was repacked from`,
        });
      }
    }
  }

  // Photos are optional: one count, never a card per repack
  const noPhoto = inputs.repacks.filter(
    (r) => !r.reversed && r.hasPhoto === false && r.performedAt >= inputs.repackPhotoSince,
  );
  if (noPhoto.length) {
    findings.push({
      checkKey: 'repack-no-photo',
      group: 'repack',
      severity: 'info',
      recordKey: 'repack-no-photo',
      stockId: null,
      title: 'Repacks with no photo',
      what: `${noPhoto.length} repack${noPhoto.length === 1 ? '' : 's'} in the last 30 days ${noPhoto.length === 1 ? 'has' : 'have'} no photo. Photos are optional: "Add photo" at the end of the repack screen.`,
      advice: null,
      actions: [],
      context: {},
      fingerprint: String(noPhoto.length),
    });
  }

  return { findings, fixes, targetIds };
};

export default checkRepacks;
