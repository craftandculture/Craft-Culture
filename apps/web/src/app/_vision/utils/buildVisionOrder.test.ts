import { describe, expect, it, vi } from 'vitest';

vi.mock('../constants/coterieAccount', () => ({
  default: {
    warehouseName: 'Coterie Vaults',
    customerCode: 'CRACU',
    siteCode: 'CV',
    defermentCode: 'CRACU',
  },
}));

import buildVisionOrder, { type VisionOrderInput } from './buildVisionOrder';

const now = new Date('2027-01-05T09:30:15Z');

const exportOrder = (): VisionOrderInput => ({
  underBondType: 'X',
  documentRef: 'UKM-2026-0004',
  deliveryPointRef: 'PC1005',
  orderDate: now,
  deliveryPoint: {
    name: 'Hillebrand Gori UK',
    line1: '1 Example Road',
    town: 'Felixstowe',
    postcode: 'IP11 1AA',
    country: 'GB',
  },
  consignee: {
    name: 'Craft & Culture FZE',
    line1: 'Al Hamra Industrial Zone',
    town: 'Ras Al Khaimah',
    country: 'AE',
  },
  collection: { by: 'Hillebrand Gori UK', vehicleRegistration: 'ab12 cde', date: now, time: '08:00' },
  contactName: 'Jyothi Krishnan',
  contactPhone: '+971 (0) 52 154 7850',
  reserveCustomer: 'PC1005',
  lines: [
    { lwin18: '1012345-2018-06-00750', rotation: '26/0012345', rotationLine: 2, cases: 1, singles: 0, salesPricePerCase: 540 },
    { lwin18: '1098765-2015-12-00750', rotation: '26/0012346', cases: 0, singles: 3, salesPricePerCase: 1200.5 },
  ],
});

describe('buildVisionOrder', () => {
  it('writes an export order Vision can read', () => {
    const { xml, fileName, problems } = buildVisionOrder(exportOrder(), now);

    expect(problems).toEqual([]);
    expect(fileName).toBe('SO270105_093015.CRACU');
    expect(xml).toContain('<!-- SCHEMA_VERSION: 49 -->');
    expect(xml).toContain('<FKUnderBondType>X</FKUnderBondType>');
    expect(xml).toContain('<OrderDate>05/01/2027</OrderDate>');
    expect(xml).toContain('<ConsigneeName>Craft &amp; Culture FZE</ConsigneeName>');
    // No postcodes in the UAE: Vision wants the country code instead
    expect(xml).toContain('<ConsigneePostcode>AE</ConsigneePostcode>');
    expect(xml).toContain('<PayCustomsDuty>N</PayCustomsDuty>');
    expect(xml).toContain('<VehicleRegistration>AB12 CDE</VehicleRegistration>');
    expect(xml).toContain('<ContactTelephoneNo>+971521547850</ContactTelephoneNo>');
    expect(xml).toContain('<FKProduct>101234520180600750</FKProduct>');
    expect(xml).toContain('<SalesPrice>1200.50</SalesPrice>');
    expect(xml).toContain('<RotationLineNo>2</RotationLineNo>');
    expect(xml).toContain('<PODLineNumber>2</PODLineNumber>');
    // Empty fields are left out, never sent blank
    expect(xml).not.toMatch(/<(\w+)><\/\1>/);
  });

  it('lists every problem instead of writing a bad file', () => {
    const order = exportOrder();
    order.documentRef = 'UKM 2026 0004';
    order.collection.vehicleRegistration = '';
    order.contactPhone = '052 154 7850';
    order.lines[1]!.rotation = '12345';
    order.lines[1]!.salesPricePerCase = null;

    const { xml, problems } = buildVisionOrder(order, now);

    expect(xml).toBeNull();
    expect(problems).toHaveLength(5);
  });

  it('puts the receiving account in the address on a transfer', () => {
    const order = exportOrder();
    order.underBondType = 'T';
    order.transferTo = { customerCode: 'MERCH01', siteCode: 'CV', reserveCode: 'CLIENT9' };

    const { xml } = buildVisionOrder(order, now);

    expect(xml).toContain('<DeliveryAddress1>MERCH01</DeliveryAddress1>');
    expect(xml).toContain('<DeliveryAddress2>CV</DeliveryAddress2>');
    expect(xml).toContain('<DeliveryAddress3>CLIENT9</DeliveryAddress3>');
  });

  it('refuses more lines than Coterie takes on a transfer', () => {
    const order = exportOrder();
    order.underBondType = 'T';
    order.transferTo = { customerCode: 'MERCH01', siteCode: 'CV' };
    order.lines = Array.from({ length: 26 }, (_, i) => ({
      lwin18: '1012345-2018-06-00750',
      rotation: `26/00${10000 + i}`,
      cases: 1,
      singles: 0,
      salesPricePerCase: 100,
    }));

    expect(buildVisionOrder(order, now).problems).toContain(
      '26 lines: Coterie takes at most 25 on one transfer. Split it.',
    );
  });
});
