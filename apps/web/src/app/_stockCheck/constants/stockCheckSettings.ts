import OPS_CHECK_OWNERS from '@/app/_teamTasks/constants/opsCheckOwners';

import type { StockCheckGroup } from '../types/StockCheck';

/** The agent-team id the checker reports under */
export const STOCK_CHECK_AGENT_ID = 'stock-checker';

/**
 * More safe fixes than this in one run and none are applied: a rule gone
 * wrong must not be able to rewrite the cellar overnight
 */
export const MAX_SAFE_FIXES = 200;

/**
 * Bays whose leftover case labels may be retired in one run, counted apart
 * from MAX_SAFE_FIXES: the first run clears a backlog of several hundred, and
 * retiring a label changes no count of wine
 */
export const MAX_LABEL_RETIREMENTS = 1000;

/** The #agent-stock incoming webhook */
export const STOCK_CHECK_SLACK_ENV = 'SLACK_AGENT_STOCK_WEBHOOK_URL';

/** Shadow mode unless this is set to 'off' */
export const STOCK_CHECK_SHADOW_ENV = 'STOCK_CHECK_SHADOW';

/** Where the review opens */
export const STOCK_EXPLORER_URL = '/platform/admin/stock-explorer';

const { WAREHOUSE, LARAINE, KEVIN, SOPHIE } = OPS_CHECK_OWNERS;

/**
 * Each group's label and who it goes to in Team Tasks: the warehouse for what
 * needs a look at the shelf or the paperwork (Laraine as backup), Kevin for
 * identity and ownership, Sophie for prices and Zoho
 */
export const STOCK_CHECK_GROUPS: Record<
  StockCheckGroup,
  { label: string; owners: string[] }
> = {
  identity: { label: 'Identity', owners: [KEVIN] },
  pack: { label: 'Pack', owners: [WAREHOUSE, LARAINE] },
  owner: { label: 'Owner', owners: [KEVIN] },
  price: { label: 'Price', owners: [SOPHIE] },
  boe: { label: 'BOE', owners: [WAREHOUSE, LARAINE] },
  repack: { label: 'Repack', owners: [WAREHOUSE, LARAINE] },
};

/** The order groups are shown in */
export const STOCK_CHECK_GROUP_ORDER: StockCheckGroup[] = [
  'identity',
  'pack',
  'owner',
  'price',
  'boe',
  'repack',
];

/**
 * Every check that can leave a finding, with its Team Tasks title
 *
 * `bridge: false` keeps a check out of Team Tasks: the counter check already
 * has its own urgent job, and the photo count is for information only.
 */
export const STOCK_CHECKS: Record<
  string,
  { group: StockCheckGroup; title: string; bridge: boolean }
> = {
  'raw-lwin': { group: 'identity', title: 'LWIN recorded without dashes', bridge: true },
  'raw-lwin-clash': { group: 'identity', title: 'Raw LWIN with a dashed twin in the same bay', bridge: true },
  'name-vs-lwin': { group: 'identity', title: 'Name disagrees with the LWIN', bridge: true },
  'producer-spellings': { group: 'identity', title: 'One wine, several producer spellings', bridge: true },
  'internal-code-no-details': { group: 'identity', title: 'Internal code with no details', bridge: true },
  'missing-vintage': { group: 'identity', title: 'Wine with no vintage', bridge: true },
  'labels-stale': { group: 'pack', title: 'Leftover case labels retired', bridge: false },
  'member-wine-hold': { group: 'owner', title: "Member's wine held for them", bridge: false },
  'pack-vs-lwin': { group: 'pack', title: 'Pack disagrees with the LWIN', bridge: true },
  'labels-vs-cases': { group: 'pack', title: 'Case labels and cases on hand disagree', bridge: true },
  'ledger-needs-count': { group: 'pack', title: 'Ledger needs a count', bridge: true },
  'counter-over-held': { group: 'pack', title: 'Holds promise more than the shelf has', bridge: false },
  'owner-vs-shipment': { group: 'owner', title: "Owner differs from the shipment's partner", bridge: true },
  'member-wine-for-sale': { group: 'owner', title: "Member's wine showing for sale", bridge: true },
  'in-transit-received': { group: 'owner', title: 'Shipment still in transit, stock already received', bridge: true },
  'price-below-cost': { group: 'price', title: 'Listed at or below cost', bridge: true },
  'price-no-cost': { group: 'price', title: 'Listed with no cost', bridge: true },
  'price-unpriced': { group: 'price', title: 'Listed with no price', bridge: true },
  'zoho-cleanup': { group: 'price', title: 'Zoho code clean-up waiting', bridge: true },
  'boe-no-shipment': { group: 'boe', title: 'No BOE and no shipment', bridge: true },
  'boe-shipment-blank': { group: 'boe', title: 'Shipment has no re-export BOE', bridge: true },
  'repack-no-boe': { group: 'repack', title: 'Repack with no BOE', bridge: true },
  'repack-no-photo': { group: 'repack', title: 'Repacks with no photo', bridge: false },
};
