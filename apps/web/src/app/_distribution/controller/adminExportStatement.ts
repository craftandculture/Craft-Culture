import { TRPCError } from '@trpc/server';
import * as XLSX from 'xlsx';
import { z } from 'zod';

import { client } from '@/database/client';
import { adminProcedure } from '@/lib/trpc/procedures';

import buildOwnerStatement from '../data/buildOwnerStatement';

/**
 * The statement as a workbook, in the columns it is argued over in
 *
 * Two audiences. The partner copy is what goes to Crurated and to Cru: the
 * wine, the bottles, what we owe per bottle and in total, and where the cost
 * came from. Trade partners never see the distributor or the buyer, nor what
 * we sold for, so it carries no outlet name or codes, no invoice price or
 * amount billed, no source invoice, no Margin and no "invoice City Drinks"
 * total, and the file is named for the partner and month only. The staff copy
 * keeps every column, for checking against what City Drinks invoice against.
 * The partner copy is the default, so a file that is sent cannot carry the
 * confidential columns by accident.
 *
 * A wine with no landed cost is exported with an empty Owed and the words in
 * its place. Exporting nil would be a figure they could add up, and the sum
 * would be wrong in our favour.
 *
 * @param ownerId - Whose statement, or null for every partner's summary
 * @param outletId - The distributor
 * @param month - The month, as YYYY-MM
 * @param audience - 'partner' (default) to send, 'staff' for the full internal copy
 * @returns The workbook, base64, and the filename to save it under
 */
const adminExportStatement = adminProcedure
  .input(
    z.object({
      ownerId: z.string().uuid().nullable(),
      outletId: z.string().uuid(),
      month: z.string().regex(/^\d{4}-\d{2}$/, 'Expected a YYYY-MM month'),
      audience: z.enum(['partner', 'staff']).default('partner'),
    }),
  )
  .mutation(async ({ input }) => {
    const forStaff = input.audience === 'staff';

    const [outlet] = await client<{ name: string }[]>`
      SELECT name FROM cons_outlets WHERE id = ${input.outletId}
    `;

    if (!outlet) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'No such outlet' });
    }

    const book = XLSX.utils.book_new();
    const money = (value: number | null) =>
      value === null ? 'no landed cost' : Math.round(value * 100) / 100;

    const owners = input.ownerId
      ? await client<{ id: string; name: string }[]>`
          SELECT id, name FROM cons_owners WHERE id = ${input.ownerId}
        `
      : await client<{ id: string; name: string }[]>`
          SELECT DISTINCT ow.id, ow.name
          FROM cons_arrangements a
          JOIN cons_owners ow ON ow.id = a.owner_id
          WHERE a.outlet_id = ${input.outletId} AND a.is_active
          ORDER BY ow.name
        `;

    const summaryRows: Record<string, string | number>[] = [];
    /*
      A statement with a wine at no cost understates what the partner is owed,
      and once exported it is sent. So nothing is exported while any sold wine
      has no cost; the page lists them with a way to the Pricing Manager.
    */
    const uncosted: string[] = [];

    /*
      A sheet name Excel will accept, unique in this workbook. Excel refuses
      [ ] : * ? / \ in a name (the file will not open or the write throws),
      allows at most 31 characters, and two owners whose names share their
      first 31 characters, or one called "Summary", would collide.
    */
    const used = new Set<string>(['summary']);
    const sheetName = (name: string) => {
      const base =
        name
          .replace(/[[\]:*?\/\\]/g, ' ')
          .replace(/^'+|'+$/g, '')
          .replace(/\s+/g, ' ')
          .trim() || 'Owner';

      for (let n = 1; ; n++) {
        const suffix = n === 1 ? '' : ` (${n})`;
        const candidate = base.slice(0, 31 - suffix.length).trim() + suffix;

        if (!used.has(candidate.toLowerCase())) {
          used.add(candidate.toLowerCase());
          return candidate;
        }
      }
    };

    for (const owner of owners) {
      const statement = await buildOwnerStatement({
        ownerId: owner.id,
        outletId: input.outletId,
        month: input.month,
      });

      if (statement.lines.length === 0) continue;

      for (const line of statement.lines) {
        if (line.dueToOwner === null) {
          uncosted.push(`${owner.name}: ${line.productName}`);
        }
      }

      const rows = statement.lines.map((line) => forStaff ? ({
        Wine: line.productName,
        'CD code': line.outletCode ?? '',
        LWIN: line.lwin18 ?? '',
        Bottles: line.bottlesSold,
        'Landed cost / btl': money(line.costPerBottle),
        'Amount owed': money(line.dueToOwner),
        'Invoice price / btl':
          line.bottlesSold > 0
            ? Math.round((line.billedToOutlet / line.bottlesSold) * 100) / 100
            : 0,
        'Amount billed': Math.round(line.billedToOutlet * 100) / 100,
        'Source invoice': line.drawnFrom
          .map((draw) => draw.docRef ?? '—')
          .join(', '),
        'Landed cost from': line.costFrom ?? '',
        'From City Drinks own stock (not billed, not owed)': line.unsettledBottles,
        Currency: line.currency ?? '',
      }) : ({
        Wine: line.productName,
        LWIN: line.lwin18 ?? '',
        Bottles: line.bottlesSold,
        'Landed cost / btl': money(line.costPerBottle),
        'Amount owed': money(line.dueToOwner),
        'Landed cost from': line.costFrom ?? '',
      }));

      const sheet = XLSX.utils.json_to_sheet(rows);

      XLSX.utils.book_append_sheet(book, sheet, sheetName(owner.name));

      summaryRows.push(forStaff ? {
        Partner: owner.name,
        Wines: statement.summary?.wines ?? 0,
        Bottles: statement.summary?.bottles ?? 0,
        'We owe them': Math.round((statement.summary?.dueToOwner ?? 0) * 100) / 100,
        'City Drinks owe us':
          Math.round((statement.summary?.billedToOutlet ?? 0) * 100) / 100,
        Margin: Math.round((statement.summary?.margin ?? 0) * 100) / 100,
        'Wines with no landed cost': statement.summary?.withoutCost ?? 0,
      } : {
        Partner: owner.name,
        Wines: statement.summary?.wines ?? 0,
        Bottles: statement.summary?.bottles ?? 0,
        'We owe them': Math.round((statement.summary?.dueToOwner ?? 0) * 100) / 100,
        'Wines with no landed cost': statement.summary?.withoutCost ?? 0,
      });
    }

    if (uncosted.length > 0) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: `${uncosted.length} sold ${uncosted.length === 1 ? 'wine has' : 'wines have'} no landed cost, so the statement would understate what is owed. Cost them first: ${uncosted.slice(0, 12).join('; ')}${uncosted.length > 12 ? '; …' : ''}`,
      });
    }

    if (summaryRows.length === 0) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: `Nothing sold at ${outlet.name} in ${input.month}, so there is no statement to export.`,
      });
    }

    const sumOf = (key: string) =>
      Math.round(
        summaryRows.reduce((sum, row) => sum + Number(row[key] ?? 0), 0) * 100,
      ) / 100;

    /*
      The total is a row on the sheet rather than a formula: the file is read
      by people who did not build it, in software we do not choose, and a
      formula that fails to recalculate reads as a number.
    */
    summaryRows.push(
      forStaff
        ? {
            Partner: 'TOTAL — invoice City Drinks',
            Wines: sumOf('Wines'),
            Bottles: sumOf('Bottles'),
            'We owe them': sumOf('We owe them'),
            'City Drinks owe us': sumOf('City Drinks owe us'),
            Margin: sumOf('Margin'),
            'Wines with no landed cost': sumOf('Wines with no landed cost'),
          }
        : {
            Partner: 'TOTAL',
            Wines: sumOf('Wines'),
            Bottles: sumOf('Bottles'),
            'We owe them': sumOf('We owe them'),
            'Wines with no landed cost': sumOf('Wines with no landed cost'),
          },
    );

    const summarySheet = XLSX.utils.json_to_sheet(summaryRows);

    book.SheetNames.unshift('Summary');
    book.Sheets.Summary = summarySheet;

    const base64 = XLSX.write(book, { type: 'base64', bookType: 'xlsx' });
    const who = input.ownerId ? (owners[0]?.name ?? 'owner') : 'all partners';

    return {
      base64,
      filename: (forStaff
        ? `${outlet.name} — ${who} — ${input.month} — staff copy.xlsx`
        : `${who} — statement — ${input.month}.xlsx`
      ).replace(
        /[/\\?%*:|"<>]/g,
        '-',
      ),
    };
  });

export default adminExportStatement;
