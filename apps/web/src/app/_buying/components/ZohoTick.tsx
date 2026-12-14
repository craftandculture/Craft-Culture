/**
 * Whether a purchase line's Zoho item exists yet, so a sales order can be
 * raised for it. Codes are made at the shipment's Sync to Zoho (Logistics) or
 * at goods-in, never at purchase (Kevin, 14 Dec 2026).
 */
const ZohoTick = ({ ready }: { ready: boolean }) =>
  ready ? (
    <span title="The Zoho item exists: a sales order can be raised for this wine" className="ml-1 rounded-full bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-inset ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-900">
      ✓ Zoho code
    </span>
  ) : (
    <span title="No Zoho item yet: it is created at the shipment's Sync to Zoho in Logistics, or at goods-in. Don't raise a sales order for it until then." className="ml-1 rounded-full bg-surface-secondary px-1.5 py-0.5 text-[10px] font-medium text-text-muted ring-1 ring-inset ring-border-muted">
      No Zoho code yet
    </span>
  );

export default ZohoTick;
