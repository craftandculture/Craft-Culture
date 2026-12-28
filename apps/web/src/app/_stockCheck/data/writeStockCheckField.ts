import { and, eq, isNull, or, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import db from '@/database/client';
import { products, wmsStock } from '@/database/schema';

import isBlank from '../utils/isBlank';

type Executor = Pick<typeof db, 'update'>;

/** The text fields a fix or its undo may write, by table */
const STOCK_FIELDS = {
  producer: wmsStock.producer,
  re_export_boe_number: wmsStock.reExportBoeNumber,
  lot_number: wmsStock.lotNumber,
} as const;

const PRODUCT_FIELDS = {
  region: products.region,
  country: products.country,
} as const;

const STOCK_KEYS = {
  producer: 'producer',
  re_export_boe_number: 'reExportBoeNumber',
  lot_number: 'lotNumber',
} as const;

/** The column still holds `expected` (any blank counts as blank) */
const stillHolds = (column: (typeof STOCK_FIELDS)[keyof typeof STOCK_FIELDS] | (typeof PRODUCT_FIELDS)[keyof typeof PRODUCT_FIELDS], expected: string | null): SQL =>
  isBlank(expected) ? or(isNull(column), sql`TRIM(${column}) = ''`)! : eq(column, expected!);

/**
 * Write one text field of one record, only if it still holds the value
 * expected
 *
 * The guard is what makes a fix and its undo safe: a fix lands only on the
 * blank (or raw code) the scan saw, and an undo only on the value the fix
 * wrote. Anything a person has changed since is left alone.
 *
 * @example
 *   const done = await writeStockCheckField(tx, 'wms_stock', id, 'producer', null, 'Chateau Margaux');
 *
 * @param tx - The transaction (or db)
 * @param table - wms_stock or products
 * @param id - The record's id
 * @param field - The field, as the fix log names it
 * @param expected - What it must hold now
 * @param value - What to write
 * @returns True when the record was written
 */
const writeStockCheckField = async (
  tx: Executor,
  table: string,
  id: string,
  field: string,
  expected: string | null,
  value: string | null,
) => {
  if (table === 'wms_stock' && field in STOCK_FIELDS) {
    const key = field as keyof typeof STOCK_FIELDS;
    const rows = await tx
      .update(wmsStock)
      .set({ [STOCK_KEYS[key]]: value, updatedAt: new Date() })
      .where(and(eq(wmsStock.id, id), stillHolds(STOCK_FIELDS[key], expected)))
      .returning({ id: wmsStock.id });
    return rows.length > 0;
  }

  if (table === 'products' && field in PRODUCT_FIELDS) {
    const key = field as keyof typeof PRODUCT_FIELDS;
    const rows = await tx
      .update(products)
      .set({ [key]: value, updatedAt: new Date() })
      .where(and(eq(products.id, id), stillHolds(PRODUCT_FIELDS[key], expected)))
      .returning({ id: products.id });
    return rows.length > 0;
  }

  throw new Error(`The stock checker does not write ${table}.${field}`);
};

export default writeStockCheckField;
