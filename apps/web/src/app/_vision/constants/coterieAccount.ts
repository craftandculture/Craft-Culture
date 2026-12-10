/**
 * C&C's account at Coterie Vaults, the UK bond since December 2026
 *
 * Coterie runs Vision WMS, so orders and pre-advices go to it as Vision EDI
 * XML (one document per file). Codes confirmed by Chris Manhart (Coterie
 * operations) on 10 Dec 2026: site LW, deferment CRACU, reserve customers
 * coded with our client references, compact 18-digit LWIN as product code.
 */
const COTERIE_ACCOUNT = {
  warehouseName: 'Coterie Vaults',
  /** HD1 FKCustomer / PA HD1 CustomerCode, and the file name suffix */
  customerCode: 'CRACU',
  /** HO2 SiteCode, two characters, from Coterie */
  siteCode: 'LW' as string | null,
  /** HU1 ExciseDefermentNumber, confirmed by Coterie */
  defermentCode: 'CRACU',
  warehousekeeperNumber: 'GBWK637080601',
  exciseWarehouseNumber: 'GB00004376493',
  address: {
    line1: 'Port One Logistics Park Unit 6',
    line2: 'Blackacre Road, Great Blakenham',
    town: 'Ipswich',
    postcode: 'IP6 0FL',
    country: 'GB',
  },
} as const;

export default COTERIE_ACCOUNT;
