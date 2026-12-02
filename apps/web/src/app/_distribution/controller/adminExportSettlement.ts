import { TRPCError } from '@trpc/server';
import * as XLSX from 'xlsx';
import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import buildMonthSettlement from '../data/buildMonthSettlement';
import buildOutrightSales from '../data/buildOutrightSales';
import getFreightRecoveries from '../data/getFreightRecoveries';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/**
 * The month's settlement as one workbook: CD statement, Owner payouts, Margin
 *
 * Laid out as Sophie's payment-run tab is, because City Drinks already check
 * that layout: their code, the wine, bottles, our invoice, price per bottle,
 * any dated cut and the amount; the adjustments; the total due; then a
 * separate "Please check: already billed" list and the oversold notes. Totals
 * are rows rather than formulas, so the file reads the same in any software.
 *
 * Refused while the month has anything outstanding (unmatched codes, a wine
 * with no cost, bottles that do not add up), unless asked for as a draft,
 * which is marked as one on every tab.
 *
 * @param outletId - The outlet
 * @param month - YYYY-MM
 * @param draft - Export even with blockers, marked DRAFT
 * @param forOutlet - The version that goes to the outlet: the CD statement
 *   only, with no owners, owner costs or margin (Sophie, 24 Nov 2026)
 * @returns The workbook, base64, and its filename
 */
const adminExportSettlement = adminProcedure
  .input(
    z.object({
      outletId: z.string().uuid(),
      month: z.string().regex(/^\d{4}-\d{2}$/, 'Expected a YYYY-MM month'),
      draft: z.boolean().default(false),
      forOutlet: z.boolean().default(false),
    }),
  )
  .mutation(async ({ input }) => {
    const [outlet] = await client<{ name: string }[]>`
      SELECT name FROM cons_outlets WHERE id = ${input.outletId}
    `;

    if (!outlet) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'No such outlet' });
    }

    const [settlement, outright] = await Promise.all([
      buildMonthSettlement(input),
      input.forOutlet ? Promise.resolve({ lines: [] }) : buildOutrightSales(input.month),
    ]);

    if (settlement.blockers.length > 0 && !input.draft) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: `Not ready to export: ${settlement.blockers.join('; ')}.`,
      });
    }

    const [year, monthNumber] = input.month.split('-');
    const monthName = `${MONTHS[Number(monthNumber) - 1]} ${year}`;
    const draftMark = settlement.blockers.length > 0 ? 'DRAFT, not final. ' : '';
    const money = (value: number) => Math.round(value * 100) / 100;

    /* CD statement */
    const cd: (string | number | null)[][] = [
      [`${draftMark}${outlet.name}: ${monthName} consignment sales`],
      [
        'Price = our invoice price per bottle (USD), matched to the invoice each bottle came from, oldest first.',
      ],
      [],
      ['CD code', 'Wine', 'Bottles', 'Invoice', 'Price / btl ($)', 'Price cut', 'Amount ($)'],
      ...settlement.cdLines.map((line) => [
        line.outletCode,
        line.productName,
        line.bottles,
        line.docRef,
        line.pricePerBottle,
        line.priceCutPct ? `${line.priceCutPct}% applied` : null,
        line.amount,
      ]),
      [
        `${MONTHS[Number(monthNumber) - 1]} sales`,
        null,
        settlement.check.billedBottles,
        null,
        null,
        null,
        settlement.totals.salesDue,
      ],
      ...settlement.adjustments.map((row) => [
        'Adjustment',
        row.description,
        null,
        null,
        null,
        null,
        money(row.amount),
      ]),
      [`TOTAL DUE FOR ${MONTHS[Number(monthNumber) - 1]?.toUpperCase()}`, null, null, null, null, null, settlement.totals.totalDue],
    ];

    if (settlement.alreadyBilled.length > 0) {
      cd.push(
        [],
        [
          'PLEASE CHECK: we think these bottles have already been billed to you on the invoices below, so they are not charged again here',
        ],
        ['CD code', 'Wine', 'Bottles', 'Our invoice', 'Price / btl ($)', null, 'Value ($)'],
        ...settlement.alreadyBilled.map((row) => [
          row.outletCode,
          row.productName,
          row.bottles,
          row.docRef,
          row.pricePerBottle,
          null,
          row.value,
        ]),
        ['TOTAL (not charged here)', null, settlement.check.alreadyBilledBottles, null, null, null, settlement.totals.alreadyBilledValue],
      );
    }

    const oversold = settlement.exceptions.filter((row) => row.kind === 'oversold');

    if (oversold.length > 0) {
      cd.push(
        [],
        ['More sold than we have invoiced, please check where these bottles came from:'],
        ...oversold.map((row) => [row.outletCode, row.productName, row.bottles, null, null, null, null]),
      );
    }

    /* Owner payouts */
    const payouts: (string | number | null)[][] = [
      [`${draftMark}What C&C owes each owner: ${monthName}`],
      [
        'Agreed price per bottle = Pricing Manager import + logistics + override on the owner’s own lot, unless the owner has an agreed basis.',
      ],
      [],
      ['Owner', 'Wine', 'CD code', 'Bottles', 'Price / btl ($)', 'Amount owed ($)', 'Price from'],
    ];

    for (const owner of settlement.payouts) {
      for (const line of owner.lines) {
        payouts.push([
          owner.ownerName,
          line.productName,
          line.outletCode,
          line.bottles,
          line.costPerBottle,
          line.amount ?? 'no cost',
          line.costFrom,
        ]);
      }

      if (owner.adjustments) {
        payouts.push([owner.ownerName, 'Adjustment', null, null, null, owner.adjustments, null]);
      }

      payouts.push([`${owner.ownerName} total`, null, null, owner.bottles, null, owner.dueToOwner, null], []);
    }

    payouts.push(['TOTAL OWED FOR CONSIGNMENT', null, null, null, null, settlement.totals.dueToOwners, null]);

    /* Outright sales: partner wine invoiced to customers, owed at the same price */
    const outrightOwed = Math.round(
      outright.lines.reduce((sum, line) => sum + (line.owed ?? 0), 0) * 100,
    ) / 100;

    if (outright.lines.length > 0) {
      payouts.push(
        [],
        ['OUTRIGHT SALES: partner wine invoiced to customers this month'],
        ['Owner', 'Wine', 'Invoice', 'Bottles', 'Price / btl ($)', 'Amount owed ($)', 'Price from', 'Customer', 'Owner from', 'Wine (import) ($)', 'Freight ($)'],
        ...[...outright.lines]
          .sort((a, b) => (a.ownerName ?? '').localeCompare(b.ownerName ?? ''))
          .map((line) => [
            line.ownerName ?? 'Owner unknown',
            line.productName,
            line.invoiceNumber,
            line.bottles,
            line.costPerBottle,
            line.owed ?? 'no cost',
            line.costFrom,
            line.customerName,
            line.needsConfirm ? `${line.ownerSource}, TO CONFIRM` : line.ownerSource,
            /* Strasky's wine and freight apart, as Sophie asked (2 Dec 2026) */
            line.winePerBottle == null ? null : money(line.winePerBottle * line.bottles),
            line.winePerBottle == null ? null : money((line.freightPerBottle ?? 0) * line.bottles),
          ]),
        ['TOTAL OWED FOR OUTRIGHT SALES', null, null, null, null, outrightOwed, null],
      );

      /* Owners paid import plus freight: the two totals and their sum */
      const splitOwners = new Map<string, { wine: number; freight: number }>();

      for (const line of outright.lines) {
        if (line.winePerBottle == null) continue;

        const name = line.ownerName ?? 'Owner unknown';
        const total = splitOwners.get(name) ?? { wine: 0, freight: 0 };

        total.wine += line.winePerBottle * line.bottles;
        total.freight += (line.freightPerBottle ?? 0) * line.bottles;
        splitOwners.set(name, total);
      }

      if (splitOwners.size > 0) {
        payouts.push([], ['WINE AND FREIGHT'], ['Owner', 'Wine (import) ($)', 'Freight ($)', 'Total ($)']);

        for (const [name, total] of splitOwners) {
          payouts.push([name, money(total.wine), money(total.freight), money(total.wine + total.freight)]);
        }
      }
    }

    /* Freight recovered from an owner (Alain), with what is still to recover */
    const recoveries = input.forOutlet
      ? new Map<string, { amount: number; left: number }>()
      : await getFreightRecoveries(input.month, outright.lines);
    let recovered = 0;

    if (recoveries.size > 0) {
      payouts.push([], ['FREIGHT RECOVERY'], ['Owner', 'Recovered this month ($)', 'Still to recover ($)']);

      for (const [partnerId, recovery] of recoveries) {
        const name =
          outright.lines.find((line) => line.ownerPartnerId === partnerId)?.ownerName ?? 'Owner';

        payouts.push([name, -recovery.amount, recovery.left]);
        recovered += recovery.amount;
      }
    }

    payouts.push(
      [],
      ['TOTAL OWED TO OWNERS', null, null, null, null, Math.round((settlement.totals.dueToOwners + outrightOwed - recovered) * 100) / 100, null],
    );

    /* Margin */
    const margin: (string | number | null)[][] = [
      [`${draftMark}C&C margin: ${monthName}`],
      [],
      ['Owner', 'Wine', 'Bottles', 'CD price ($)', 'Owner price ($)', 'Margin ($)'],
    ];

    for (const owner of settlement.payouts) {
      for (const line of owner.lines) {
        margin.push([
          owner.ownerName,
          line.productName,
          line.bottles,
          line.billed,
          line.amount,
          line.amount === null ? null : money(line.billed - line.amount),
        ]);
      }
    }

    margin.push(
      ['CONSIGNMENT TOTAL', null, null, settlement.totals.salesDue, settlement.totals.dueToOwners, settlement.totals.margin],
    );

    if (outright.lines.length > 0) {
      const sold = outright.lines.reduce((sum, line) => sum + line.soldPerBottle * line.bottles, 0);

      margin.push(
        [],
        ['Outright sales', null, null, 'Sold at ($)', 'Owner price ($)', 'Margin ($)'],
        ...outright.lines.map((line) => [
          line.ownerName,
          line.productName,
          line.bottles,
          money(line.soldPerBottle * line.bottles),
          line.owed,
          line.owed === null ? null : money(line.soldPerBottle * line.bottles - line.owed),
        ]),
        ['OUTRIGHT TOTAL', null, null, money(sold), outrightOwed, money(sold - outrightOwed)],
      );
    }

    const book = XLSX.utils.book_new();

    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(cd), 'CD statement');

    /* The outlet's copy stops here: nothing about owners, costs or margin */
    if (input.forOutlet) {
      return {
        base64: XLSX.write(book, { type: 'base64', bookType: 'xlsx' }) as string,
        filename: `${outlet.name} statement ${input.month}${draftMark ? ' DRAFT' : ''}.xlsx`.replace(
          /[/\\?%*:|"<>]/g,
          '-',
        ),
      };
    }

    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(payouts), 'Owner payouts');
    XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(margin), 'Margin');

    if (settlement.exceptions.length > 0) {
      XLSX.utils.book_append_sheet(
        book,
        XLSX.utils.aoa_to_sheet([
          ['Type', 'CD code', 'Wine', 'Bottles', 'Detail'],
          ...settlement.exceptions.map((row) => [
            row.kind,
            row.outletCode,
            row.productName,
            row.bottles,
            row.detail,
          ]),
        ]),
        'Exceptions',
      );
    }

    return {
      base64: XLSX.write(book, { type: 'base64', bookType: 'xlsx' }) as string,
      filename: `${outlet.name} settlement ${input.month}${draftMark ? ' DRAFT' : ''}.xlsx`.replace(
        /[/\\?%*:|"<>]/g,
        '-',
      ),
    };
  });

export default adminExportSettlement;
