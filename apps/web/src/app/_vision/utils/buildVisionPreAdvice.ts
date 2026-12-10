import type { VisionAddress } from './buildVisionOrder';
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

/** Vision versions SO and PA separately; the PA page states no number, so the SO's is used */
export const VISION_PREADVICE_SCHEMA = 49;

/**
 * Pre-advice types C&C sends. Vision's list has more, but only these can be
 * submitted by a customer: PUR a purchase, CTO stock taken on from another
 * bond (our LCB stock), RCI goods for a reserve customer, SPL supplier samples.
 */
export type VisionPreAdviceType = 'PUR' | 'CTO' | 'RCI' | 'SPL';

export interface VisionPreAdviceLine {
  lwin18: string;
  /** What is on the case, max 50 characters: producer, wine, vintage */
  description: string;
  /** Producer, mandatory at an excise warehouse (small-producer duty relief) */
  brand: string;
  vintage: number | null;
  bottlesPerCase: number;
  bottleSizeMl: number;
  cases: number;
  singles: number;
  /** Per CASE, in the currency it was bought in, never converted */
  costPerCase: number;
  currency: string;
  /** ISO country the goods are sent from, when not the supplier's */
  consignedFrom?: string | null;
  /** The member the wine belongs to, e.g. PC1005 */
  reserveCustomer?: string | null;
  abv?: number | null;
}

export interface VisionPreAdviceInput {
  type: VisionPreAdviceType;
  /** Our reference, which the haulier quotes when booking in (max 20) */
  poNumber: string;
  poDate: Date;
  expectedDeliveryDate: Date;
  supplier: VisionAddress & {
    contactName: string;
    phone?: string | null;
    email?: string | null;
    accountCode?: string | null;
  };
  shipperName?: string | null;
  onPallets?: boolean;
  lines: VisionPreAdviceLine[];
}

/**
 * Build one Vision pre-advice file for Coterie Vaults
 *
 * Tells the warehouse what is coming before it arrives, so the goods are
 * receipted against our product codes (the compact LWIN18) and, where a
 * reserve code is given, straight onto the member's reserve. Follows the
 * 1201 multi-owner PA XML structure; one pre-advice per file.
 *
 * @example
 *   const { xml, fileName, problems } = buildVisionPreAdvice({ type: 'PUR', ... });
 */
const buildVisionPreAdvice = (input: VisionPreAdviceInput, now = new Date()) => {
  const account = COTERIE_ACCOUNT;
  const problems: string[] = [];
  const { supplier } = input;

  if (!account.siteCode) problems.push("Coterie's site code is not set yet (COTERIE_ACCOUNT.siteCode).");
  if (!/^[A-Za-z0-9/_#.-]{1,20}$/.test(input.poNumber)) {
    problems.push(`Reference "${input.poNumber}" may only use letters, numbers and / - _ # . (max 20).`);
  }
  if (input.lines.length === 0) problems.push('The pre-advice has no lines.');
  if (!supplier.name.trim()) problems.push('Supplier name is missing.');
  if (!supplier.contactName.trim()) problems.push('Supplier contact name is missing.');
  if (!supplier.line1.trim()) problems.push('Supplier address line 1 is missing.');
  if (supplier.town.replace(/[^A-Za-z]/g, '').length < 3) problems.push('Supplier town needs at least three letters.');
  if (!/^[A-Z]{2}$/.test(supplier.country)) problems.push('Supplier country must be a two-letter code.');
  if (!supplier.postcode?.trim()) problems.push('Supplier postcode is missing.');
  const phone = e164(supplier.phone);
  if (supplier.phone && !phone) problems.push('Supplier phone must include the country code, e.g. +33 1 23 45 67 89.');

  input.lines.forEach((line, index) => {
    const n = index + 1;
    const code = visionProductCode(line.lwin18);
    if (!/^\d{18}$/.test(code)) problems.push(`Line ${n}: ${line.lwin18} is not an 18-digit LWIN.`);
    if (!line.description.trim()) problems.push(`Line ${n}: description is missing.`);
    if (!line.brand.trim()) problems.push(`Line ${n}: producer (brand) is missing.`);
    if (!(line.bottlesPerCase > 0)) problems.push(`Line ${n}: bottles per case must be more than 0.`);
    if (!(line.bottleSizeMl > 0)) problems.push(`Line ${n}: bottle size is missing.`);
    if (line.cases <= 0 && line.singles <= 0) problems.push(`Line ${n}: no cases or bottles expected.`);
    if (!(line.costPerCase > 0)) problems.push(`Line ${n}: purchase cost per case is missing.`);
    if (!/^[A-Z]{3}$/.test(line.currency)) problems.push(`Line ${n}: currency must be a three-letter code.`);
    if (line.reserveCustomer && !/^[A-Za-z0-9]{1,8}$/.test(line.reserveCustomer)) {
      problems.push(`Line ${n}: reserve code "${line.reserveCustomer}" must be up to 8 letters or numbers (PC1005, no dash).`);
    }
  });

  const fileName = `PA${visionStamp(now)}.${account.customerCode}`;
  if (problems.length > 0) return { xml: null, fileName, problems };

  const totalCases = input.lines.reduce((sum, line) => sum + line.cases, 0);

  const preAdvice = [
    '  <PA>',
    segment('HD', [
      ['CustomerCode', account.customerCode],
      ['CustomerPONumber', input.poNumber],
      ['CustomerPODate', visionDate(input.poDate)],
    ]),
    segment('HO', [
      ['SiteCode', account.siteCode],
      ['DeliveryType', input.type],
      ['ExpectedDeliveryDate', visionDate(input.expectedDeliveryDate)],
      ['Container', 'N'],
      ['OnPallets', input.onPallets ? 'Y' : 'N'],
      ['SupplierName', supplier.name],
      ['SupplierContactName', supplier.contactName],
      ['SupplierAccountCode', supplier.accountCode],
      ['SupplierAddressLine1', supplier.line1],
      ['SupplierAddressLine2', supplier.line2],
      ['SupplierAddressLine3', supplier.line3],
      ['SupplierTown', supplier.town],
      ['SupplierPostcode', supplier.postcode],
      ['SupplierCountry', supplier.country],
      ['SupplierTelephone', phone],
      ['SupplierEmail', supplier.email],
      ['ShipperName', input.shipperName],
      ['ExpectedNoOfLines', input.lines.length],
      ['ExpectedNoOfCases', totalCases],
      ['ArrangeCollection', 'N'],
    ]),
    ...input.lines.map((line, index) =>
      segment('LO', [
        ['ProductCode', visionProductCode(line.lwin18)],
        ['DescriptionOfGoods', line.description.slice(0, 50)],
        ['CountryWhenceConsigned', line.consignedFrom],
        ['ReserveCustomerDetail', line.reserveCustomer],
        ['SinglesPerUnit', line.bottlesPerCase],
        ['SingleSize', (line.bottleSizeMl / 1000).toFixed(4)],
        ['ExpectedUnits', line.cases],
        ['ExpectedSingles', line.singles],
        ['ProductCostPerUnit', money(line.costPerCase)],
        ['ProductCostCurrency', line.currency],
        ['PALineNo', index + 1],
        ['Vintage', line.vintage ? String(line.vintage) : 'NV'],
        ['Brand', line.brand.slice(0, 50)],
        ['Strength', line.abv ? line.abv.toFixed(2) : null],
      ]),
    ),
    '  </PA>',
  ].join('\n');

  const xml = `${visionHeader(VISION_PREADVICE_SCHEMA)}\n<PREADVICES>\n${preAdvice}\n</PREADVICES>\n`;
  return { xml, fileName, problems };
};

export default buildVisionPreAdvice;
