import db from '@/database/client';
import { settings } from '@/database/schema';
import logger from '@/utils/logger';

import { INVOICE_SYNC_STATE_KEY } from './getInvoiceSyncState';
import type { InvoiceSyncState } from '../utils/planInvoiceSync';

/**
 * Record where this Zoho invoice sync got to, once it has succeeded
 *
 * A failed write is logged, not thrown: the next run then re-reads from the
 * older cursor, or lists everything, which costs calls but loses nothing.
 *
 * @example
 *   await saveInvoiceSyncState({ cursor: start.toISOString(), fullSweepOn: '2026-12-16' });
 *
 * @param state - The cursor and last full listing day to store
 */
const saveInvoiceSyncState = async (state: InvoiceSyncState) => {
  const value = JSON.stringify(state);

  try {
    await db
      .insert(settings)
      .values({ key: INVOICE_SYNC_STATE_KEY, value })
      .onConflictDoUpdate({ target: settings.key, set: { value, updatedAt: new Date() } });
  } catch (error) {
    logger.warn('Zoho invoice sync state not saved', { error });
  }
};

export default saveInvoiceSyncState;
