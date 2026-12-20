import { createTRPCRouter } from '@/lib/trpc/trpc';

import adminCreateQuoteDraft from './controller/adminCreateQuoteDraft';
import adminDeleteSalesQuote from './controller/adminDeleteSalesQuote';
import adminGetLinePrices from './controller/adminGetLinePrices';
import adminGetSalesQuote from './controller/adminGetSalesQuote';
import adminGetSalesQuotes from './controller/adminGetSalesQuotes';
import adminGetSelectableLines from './controller/adminGetSelectableLines';
import adminMarkQuoteLost from './controller/adminMarkQuoteLost';
import adminSaveSalesQuote from './controller/adminSaveSalesQuote';
import adminSetSalesQuoteStatus from './controller/adminSetSalesQuoteStatus';

/**
 * Sales quotes router
 *
 * Team-built, client-facing offer pages rendered with the standard branded
 * template and served publicly at /q/<slug>.
 *
 * Distinct from the `quotes` router, which drives the partner buy-request
 * workflow (buy request → C&C review → PO → payment) and outputs a PDF. These
 * are outbound sales offers: selectable lines, template options, one link.
 *
 * Every procedure is admin-only — quotes expose cost-derived pricing.
 */
const salesQuotesRouter = createTRPCRouter({
  admin: createTRPCRouter({
    selectableLines: adminGetSelectableLines,
    linePrices: adminGetLinePrices,
    getMany: adminGetSalesQuotes,
    getOne: adminGetSalesQuote,
    save: adminSaveSalesQuote,
    setStatus: adminSetSalesQuoteStatus,
    delete: adminDeleteSalesQuote,
    // staff turn a client's acceptance into a Zoho draft; never automatic
    createZohoDraft: adminCreateQuoteDraft,
    markLost: adminMarkQuoteLost,
  }),
});

export default salesQuotesRouter;
