/**
 * C&C's account at Coterie Vaults, the UK bond since December 2026
 *
 * Coterie runs Vision WMS, so orders and pre-advices go to it as Vision EDI
 * XML (one document per file). The site code is issued by Coterie and is not
 * known yet: until it is set, building a file fails with a clear message
 * rather than sending a guess the warehouse would reject.
 */
const COTERIE_ACCOUNT = {
  warehouseName: 'Coterie Vaults',
  /** HD1 FKCustomer / PA HD1 CustomerCode, and the file name suffix */
  customerCode: 'CRACU',
  /** HO2 SiteCode, two characters, from Coterie */
  siteCode: null as string | null,
  /** HU1 ExciseDefermentNumber: Vision says this is usually the customer code */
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
