import { eq } from 'drizzle-orm';

import db from '@/database/client';
import { settings } from '@/database/schema';
import logger from '@/utils/logger';

import type { InvoiceSyncState } from '../utils/planInvoiceSync';

/** The `settings` key holding the invoice sync's cursor and last full listing */
export const INVOICE_SYNC_STATE_KEY = 'zoho_invoice_sync_state';

/**
 * Read where the last Zoho invoice sync got to
 *
 * Fails open to null, which makes the next run a full listing.
 *
 * @example
 *   const state = await getInvoiceSyncState(); // { cursor, fullSweepOn } | null
 */
const getInvoiceSyncState = async () => {
  try {
    const [row] = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, INVOICE_SYNC_STATE_KEY))
      .limit(1);

    if (!row) return null;
    const parsed: unknown = JSON.parse(row.value);

    return parsed && typeof parsed === 'object' ? (parsed as InvoiceSyncState) : null;
  } catch (error) {
    logger.warn('Zoho invoice sync state not read; listing everything', { error });
    return null;
  }
};

export default getInvoiceSyncState;
