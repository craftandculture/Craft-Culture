import wineKey from '@/app/_distribution/utils/wineKey';
import { IN_TRANSIT_SHIPMENT_STATUSES } from '@/app/_wms/utils/inboundShipmentStatuses';

import isOnHand from './isOnHand';
import openInStockExplorer from './openInStockExplorer';
import rowContext from './rowContext';
import type {
  StockCheckFinding,
  StockCheckInputs,
  StockCheckOutcome,
  StockCheckStockRow,
} from '../types/StockCheck';

const IN_TRANSIT = new Set<string>(IN_TRANSIT_SHIPMENT_STATUSES);

/**
 * Owner and status: is each row held for the right owner, in the right state?
 *
 * Never fixes anything: whose wine it is, and whether it is for sale, are
 * always a person's decision. Reports stock whose owner differs from the
 * shipment's partner with no ownership transfer on record, a member's wine on
 * the price list with no live offer behind it (getCollectorStockHolds ×
 * onPriceListConditions), and shipments still marked in transit whose stock
 * has already been received.
 *
 * @param inputs - The run's loaded data
 * @returns Findings for review (never fixes)
 */
const checkOwner = (inputs: StockCheckInputs): StockCheckOutcome => {
  const findings: StockCheckFinding[] = [];
  const shipments = new Map(inputs.shipments.map((s) => [s.id, s]));
  const transfers = new Set(inputs.ownershipTransfers);
  const unoffered = new Set(inputs.unofferedCollectorStockIds);

  for (const row of inputs.stock) {
    if (!isOnHand(row)) continue;
    const shipment = row.shipmentId ? shipments.get(row.shipmentId) : undefined;

    if (
      shipment?.partnerId &&
      shipment.partnerId !== row.ownerId &&
      !transfers.has(`${row.ownerId}|${wineKey(row.lwin18)}`)
    ) {
      findings.push({
        checkKey: 'owner-vs-shipment',
        group: 'owner',
        severity: 'amber',
        recordKey: row.id,
        stockId: row.id,
        title: "Owner differs from the shipment's partner",
        what: `Held for ${row.ownerName}, but shipment ${shipment.shipmentNumber ?? ''} came in for another partner, and no ownership transfer is on record.`,
        advice: 'If the wine was sold or moved, record the transfer; if the owner is wrong, transfer it back.',
        actions: [openInStockExplorer(row.lwin18, 'Open to transfer ownership')],
        context: rowContext(row),
        fingerprint: `${row.ownerId}|${shipment.partnerId}`,
      });
    }

    // On the price list (onPriceListConditions) yet a member's own wine
    const listed =
      row.availableCases > 0 && row.quantityCases > 0 && !row.notForSale;
    if (listed && row.ownerType === 'private_collector' && unoffered.has(row.id)) {
      findings.push({
        checkKey: 'member-wine-for-sale',
        group: 'owner',
        severity: 'red',
        recordKey: row.id,
        stockId: row.id,
        title: "Member's wine showing for sale",
        what: `${row.ownerName}'s wine is on the price list, with no sale offer from them behind it.`,
        advice: 'Hold it for the member, unless they have agreed to sell (then record their offer).',
        actions: [{ kind: 'holdForOwner', stockId: row.id }, openInStockExplorer(row.lwin18)],
        context: rowContext(row),
        fingerprint: `${row.notForSale}|${row.availableCases}`,
      });
    }
  }

  // A shipment still in transit whose stock is already on our shelves
  const received = new Map<string, StockCheckStockRow[]>();
  for (const row of inputs.stock) {
    if (!row.shipmentId) continue;
    received.set(row.shipmentId, [...(received.get(row.shipmentId) ?? []), row]);
  }

  for (const shipment of inputs.shipments) {
    const rows = received.get(shipment.id);
    if (!rows?.length || !IN_TRANSIT.has(shipment.status)) continue;

    findings.push({
      checkKey: 'in-transit-received',
      group: 'owner',
      severity: 'amber',
      recordKey: shipment.id,
      stockId: null,
      title: 'Shipment still in transit, stock already received',
      what: `${shipment.shipmentNumber ?? 'A shipment'} is "${shipment.status.replace(/_/g, ' ')}", but ${rows.length} stock line${rows.length === 1 ? ' is' : 's are'} already received from it, so its wine also counts as inbound.`,
      advice: 'Move the shipment on to received (or delivered).',
      actions: [{ kind: 'link', href: `/platform/admin/logistics/${shipment.id}`, label: 'Open the shipment' }],
      context: { productName: shipment.shipmentNumber, cases: rows.reduce((s, r) => s + r.quantityCases, 0) },
      fingerprint: shipment.status,
    });
  }

  return { findings, fixes: [] };
};

export default checkOwner;
