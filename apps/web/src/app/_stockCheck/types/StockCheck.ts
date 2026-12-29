import type { LedgerDiff } from '@/app/_wms/utils/planLedgerReconcile';

/** The six kinds of problem the checker looks for, as the review queue groups them */
export type StockCheckGroup = 'identity' | 'pack' | 'owner' | 'price' | 'boe' | 'repack';

/** 🔴 costs money or sells the wrong wine; 🟠 data to put right; ⚪ for information */
export type StockCheckSeverity = 'red' | 'amber' | 'info';

/** A button on a review card; each calls an existing staff action or opens a screen */
export type StockCheckAction =
  | {
      kind: 'fixPack';
      stockId: string;
      caseConfig: number;
      label: string;
      reason: string;
    }
  | { kind: 'setBoe'; stockId: string }
  | { kind: 'setWineDetails'; lwin18: string }
  | { kind: 'holdForOwner'; stockId: string }
  | { kind: 'link'; href: string; label: string };

/** The wine, bay, owner and cases a card shows under its title */
export interface StockCheckContext {
  productName?: string | null;
  lwin18?: string | null;
  locationCode?: string | null;
  ownerName?: string | null;
  cases?: number | null;
}

/** One problem for a person to decide on */
export interface StockCheckFinding {
  checkKey: string;
  group: StockCheckGroup;
  severity: StockCheckSeverity;
  /** What it is about: a stock row, a wine, a shipment; unique within the check */
  recordKey: string;
  stockId: string | null;
  title: string;
  /** What is wrong, in plain words */
  what: string;
  /** What to do about it */
  advice: string | null;
  actions: StockCheckAction[];
  context: StockCheckContext;
  /**
   * The values the finding was judged on. A dismissed finding stays quiet
   * until this changes.
   */
  fingerprint: string;
}

/** The fields a safe fix may write; nothing else is ever changed by the checker */
export type StockCheckFixField =
  | 'lwin18'
  | 'producer'
  | 'region'
  | 'country'
  | 're_export_boe_number'
  | 'lot_number'
  | 'counters'
  | 'merge'
  | 'not_for_sale'
  | 'retire_labels';

/** One change the checker makes on its own, logged with before and after */
export interface StockCheckFix {
  checkKey: string;
  group: StockCheckGroup;
  targetTable: 'wms_stock' | 'products' | 'wms_case_labels';
  targetId: string;
  stockId: string | null;
  field: StockCheckFixField;
  before: string | null;
  after: string | null;
  /** The line as the Fixed overnight sheet shows it */
  what: string;
}

export interface StockCheckStockRow {
  id: string;
  lwin18: string;
  ownerId: string;
  ownerName: string;
  ownerType: string | null;
  productName: string;
  producer: string | null;
  vintage: number | null;
  category: string | null;
  caseConfig: number | null;
  bottleSize: string | null;
  quantityCases: number;
  openBottles: number;
  reservedCases: number;
  availableCases: number;
  reExportBoeNumber: string | null;
  lotNumber: string | null;
  shipmentId: string | null;
  notForSale: boolean;
  pickOnly: boolean;
  locationId: string;
  locationCode: string | null;
  locationType: string | null;
  /** ISO time, to pick the oldest row of a duplicate pair as the one kept */
  createdAt: string;
}

export interface StockCheckShipment {
  id: string;
  shipmentNumber: string | null;
  partnerId: string | null;
  status: string;
  reExportBoeNumber: string | null;
}

export interface StockCheckLwinWine {
  lwin7: string;
  displayName: string;
  producerTitle: string | null;
  producerName: string | null;
  region: string | null;
  country: string | null;
}

export interface StockCheckProduct {
  id: string;
  lwin18: string;
  region: string | null;
  country: string | null;
}

/** Sealed, active case labels in one bay for one wine */
export interface StockCheckLabelCount {
  lwin18: string;
  locationId: string;
  active: number;
  /** The labels themselves, so a retirement can be logged and undone */
  labelIds: string[];
}

export interface StockCheckCounterDrift {
  stockId: string;
  reservedBefore: number;
  availableBefore: number;
  reservedAfter: number;
  availableAfter: number;
  held: number;
  onShelf: number;
  overHeld: boolean;
}

export interface StockCheckRepack {
  id: string;
  repackNumber: string;
  sourceStockId: string | null;
  targetStockIds: string[];
  performedAt: string;
  /** Null when the photos column is not there yet */
  hasPhoto: boolean | null;
  reversed: boolean;
}

/** A listed holding the Pricing Manager would flag */
export interface StockCheckPricingIssue {
  lwin18: string;
  ownerId: string;
  ownerName: string | null;
  productName: string;
  noCost: boolean;
  unpriced: boolean;
  belowCost: boolean;
  landed: number | null;
  sellPrice: number | null;
}

/** Everything the checks read, loaded once per run */
export interface StockCheckInputs {
  stock: StockCheckStockRow[];
  shipments: StockCheckShipment[];
  lwinWines: StockCheckLwinWine[];
  products: StockCheckProduct[];
  labelCounts: StockCheckLabelCount[];
  counterDrift: StockCheckCounterDrift[];
  ledgerDiffs: LedgerDiff[];
  repacks: StockCheckRepack[];
  /** `${toOwnerId}|${wineKey}` for every ownership transfer on record */
  ownershipTransfers: string[];
  /**
   * Member-owned rows no live offer covers, as getCollectorStockHolds judges
   * them: wine that must not be on sale
   */
  unofferedCollectorStockIds: string[];
  pricingIssues: StockCheckPricingIssue[];
  /** Zoho code clean-up items still to run; null when Zoho could not be read */
  zohoCleanupCount: number | null;
  /** Repacks on or after this ISO date are counted for a missing photo */
  repackPhotoSince: string;
}

/** What one check found */
export interface StockCheckOutcome {
  findings: StockCheckFinding[];
  fixes: StockCheckFix[];
}
