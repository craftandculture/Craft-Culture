import {
  e164,
  money,
  segment,
  visionDate,
  visionHeader,
  visionProductCode,
  visionStamp,
} from './visionXml';
import COTERIE_ACCOUNT from '../constants/coterieAccount';

/** The Vision sales order (1501) schema this builder writes */
export const VISION_ORDER_SCHEMA = 49;

export interface VisionAddress {
  name: string;
  line1: string;
  line2?: string | null;
  line3?: string | null;
  town: string;
  postcode?: string | null;
  /** ISO 3166 two-letter code; GB for the UK */
  country: string;
}

export interface VisionOrderLine {
  lwin18: string;
  /** YY/Dnnnnnn as the warehouse issued it */
  rotation: string;
  rotationLine?: number | null;
  cases: number;
  singles: number;
  /** Per case, in the warehouse's currency (GBP) */
  salesPricePerCase: number | null;
}

export interface VisionOrderInput {
  /**
   * X export outside the EU, U UK bond to bond, T transfer to another
   * account at the same warehouse. Duty-paid orders are never sent: C&C's UK
   * stock stays in bond.
   */
  underBondType: 'X' | 'U' | 'T';
  /** Our order reference, e.g. UKM-2026-0004 */
  documentRef: string;
  /** Who the goods are for, e.g. the member's PC code */
  deliveryPointRef: string;
  orderDate: Date;
  /**
   * The delivery point. For X the exporter arranging the export (the
   * forwarder), for U the receiving bond, for T the receiving account
   */
  deliveryPoint: VisionAddress;
  /** Who is buying the goods: C&C FZE on a move to the UAE */
  consignee: VisionAddress;
  /** Collection by a third party (COLL): who, which vehicle, when */
  collection: {
    by: string;
    vehicleRegistration: string;
    date: Date;
    /** HH:mm; Vision suggests 08:00 when unknown */
    time: string;
  };
  contactName?: string | null;
  contactPhone?: string | null;
  deliveryInstructions?: string | null;
  pickInstructions?: string | null;
  customerPoRef?: string | null;
  /** Reserve customer code, e.g. PC1005, to pick only from that member's stock */
  reserveCustomer?: string | null;
  /** For T orders: the receiving account's customer and site codes */
  transferTo?: { customerCode: string; siteCode: string; reserveCode?: string | null } | null;
  lines: VisionOrderLine[];
}

/**
 * Build one Vision sales order file for Coterie Vaults
 *
 * One order per file, as Vision requires. Fields follow the 1501 SO XML
 * structure for an excise warehouse: the HU underbond segment is always
 * sent, customs duty is never paid on goods leaving the UK, the AWRS field
 * says UNDERBOND, and every line names its rotation because C&C's stock
 * belongs to reserve customers.
 *
 * Returns problems instead of throwing so the screen can list them all at
 * once; the XML is only returned when there are none.
 *
 * @example
 *   const { xml, fileName, problems } = buildVisionOrder({ underBondType: 'X', ... });
 */
const buildVisionOrder = (input: VisionOrderInput, now = new Date()) => {
  const account = COTERIE_ACCOUNT;
  const problems: string[] = [];
  const isTransfer = input.underBondType === 'T';

  if (!account.siteCode) problems.push("Coterie's site code is not set yet (COTERIE_ACCOUNT.siteCode).");
  if (!/^[A-Za-z0-9/_#.-]{1,30}$/.test(input.documentRef)) {
    problems.push(`Order reference "${input.documentRef}" may only use letters, numbers and / - _ # . (max 30).`);
  }
  if (input.lines.length === 0) problems.push('The order has no lines.');
  const maxLines = isTransfer ? 25 : 50;
  if (input.lines.length > maxLines) {
    problems.push(`${input.lines.length} lines: Coterie takes at most ${maxLines} on one ${isTransfer ? 'transfer' : 'order'}. Split it.`);
  }

  for (const [label, address] of [
    ['Delivery point', input.deliveryPoint],
    ['Consignee', input.consignee],
  ] as const) {
    if (!address.name.trim()) problems.push(`${label} name is missing.`);
    if (!address.line1.trim()) problems.push(`${label} address line 1 is missing.`);
    if (address.town.replace(/[^A-Za-z]/g, '').length < 3) problems.push(`${label} town needs at least three letters.`);
    if (!/^[A-Z]{2}$/.test(address.country)) problems.push(`${label} country must be a two-letter code.`);
    if (address.country === 'GB' && !address.postcode?.trim()) problems.push(`${label} needs a postcode for a UK address.`);
  }

  if (isTransfer && !input.transferTo) problems.push('A transfer needs the receiving customer and site codes.');
  if (!input.collection.by.trim()) problems.push('Who is collecting is missing.');
  if (!input.collection.vehicleRegistration.trim()) problems.push('The collecting vehicle registration is missing.');
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.collection.time)) problems.push('Collection time must be HH:mm.');

  const phone = e164(input.contactPhone);
  if (input.contactPhone && !phone) problems.push('Contact phone must include the country code, e.g. +44 7700 900123.');

  const seen = new Set<string>();
  input.lines.forEach((line, index) => {
    const n = index + 1;
    const code = visionProductCode(line.lwin18);
    if (code.length > 20) problems.push(`Line ${n}: product code ${code} is longer than 20 characters.`);
    if (!/^\d{2}\/[0-9TPD]\d+$/.test(line.rotation) || line.rotation.length > 10) {
      problems.push(`Line ${n}: rotation "${line.rotation}" is not in Vision's YY/Dnnnnnn form.`);
    }
    if (line.cases <= 0 && line.singles <= 0) problems.push(`Line ${n}: no cases or bottles to send.`);
    if (!line.salesPricePerCase || line.salesPricePerCase <= 0) {
      problems.push(`Line ${n}: a value per case is required for an underbond order.`);
    }
    const key = `${line.rotation}#${line.rotationLine ?? 0}`;
    if (seen.has(key)) problems.push(`Line ${n}: rotation ${line.rotation} appears twice.`);
    seen.add(key);
  });

  const fileName = `SO${visionStamp(now)}.${account.customerCode}`;
  if (problems.length > 0) return { xml: null, fileName, problems };

  const delivery = isTransfer
    ? {
        ...input.deliveryPoint,
        line1: input.transferTo!.customerCode,
        line2: input.transferTo!.siteCode,
        line3: input.transferTo!.reserveCode ?? null,
      }
    : input.deliveryPoint;
  const consigneePostcode = input.consignee.postcode?.trim() || input.consignee.country;

  const order = [
    '  <SO>',
    segment('HD', [
      ['FKCustomer', account.customerCode],
      ['FKUnderBondType', input.underBondType],
      ['DocumentRef', input.documentRef],
      ['DPAccountRef', input.deliveryPointRef],
      ['OrderDate', visionDate(input.orderDate)],
      ['DeliveryName', delivery.name],
      ['DeliveryAddress1', delivery.line1],
      ['DeliveryAddress2', delivery.line2],
      ['DeliveryAddress3', delivery.line3],
      ['DeliveryTownOrCounty', delivery.town],
      ['DeliveryPostcode', delivery.postcode],
      ['DeliveryCountry', delivery.country],
      ['ContactName', input.contactName],
      ['ContactTelephoneNo', phone],
    ]),
    segment('HO', [
      ['FKSalesOrderType', 1],
      ['SiteCode', account.siteCode],
      ['DeliveryInstructions1', input.deliveryInstructions],
      ['PickInstructions', input.pickInstructions],
      ['CustomerPORef', input.customerPoRef],
      ['BookedOrCollectionDate', visionDate(input.collection.date)],
      ['CollectionDeliveryArea', 'COLL'],
      ['CollectionBy', input.collection.by],
      ['VehicleRegistration', input.collection.vehicleRegistration.toUpperCase()],
      ['CollectionTime', input.collection.time],
      ['AWRS', 'UNDERBOND'],
      ['ResCust', input.reserveCustomer],
      ['GDPR_Type', 0],
    ]),
    segment('HU', [
      ['ExciseDefermentNumber', account.defermentCode],
      ['PayCustomsDuty', 'N'],
      ['ConsigneeName', input.consignee.name],
      ['ConsigneeAddress1', input.consignee.line1],
      ['ConsigneeAddress2', input.consignee.line2],
      ['ConsigneeAddress3', input.consignee.line3],
      ['ConsigneeAddress4', input.consignee.town],
      ['ConsigneePostcode', consigneePostcode],
      ['ConsigneeCountry', input.consignee.country],
    ]),
    ...input.lines.map((line, index) =>
      segment('LD', [
        ['FKProduct', visionProductCode(line.lwin18)],
        ['RotationNo', line.rotation],
        ['RotationLineNo', line.rotationLine || null],
        ['UnitsOrdered', line.cases],
        ['SinglesOrdered', line.singles],
        ['SalesPrice', money(line.salesPricePerCase!)],
        ['PODLineNumber', index + 1],
      ]),
    ),
    '  </SO>',
  ].join('\n');

  const xml = `${visionHeader(VISION_ORDER_SCHEMA)}\n<ORDERS>\n${order}\n</ORDERS>\n`;
  return { xml, fileName, problems };
};

export default buildVisionOrder;
