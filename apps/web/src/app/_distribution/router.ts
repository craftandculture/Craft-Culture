import { createTRPCRouter } from '@/lib/trpc/trpc';

import adminAddAdjustment from './controller/adminAddAdjustment';
import adminAddPartnerAdjustment from './controller/adminAddPartnerAdjustment';
import adminApproveMonth from './controller/adminApproveMonth';
import adminAutoLinkCodes from './controller/adminAutoLinkCodes';
import adminConfirmOutrightOwner from './controller/adminConfirmOutrightOwner';
import adminConfirmSale from './controller/adminConfirmSale';
import adminDeriveSold from './controller/adminDeriveSold';
import adminExportSettlement from './controller/adminExportSettlement';
import adminExportStatement from './controller/adminExportStatement';
import adminGetBalances from './controller/adminGetBalances';
import adminGetCodeSuggestions from './controller/adminGetCodeSuggestions';
import adminGetDuplicateWines from './controller/adminGetDuplicateWines';
import adminGetInvoices from './controller/adminGetInvoices';
import adminGetLineDuplicates from './controller/adminGetLineDuplicates';
import adminGetMonthSummary from './controller/adminGetMonthSummary';
import adminGetOwed from './controller/adminGetOwed';
import adminGetPartnerStatements from './controller/adminGetPartnerStatements';
import adminGetSettlement from './controller/adminGetSettlement';
import adminGetSetup from './controller/adminGetSetup';
import adminGetStatement from './controller/adminGetStatement';
import adminGetUnmatchedLines from './controller/adminGetUnmatchedLines';
import adminImportOutletCodes from './controller/adminImportOutletCodes';
import adminImportOutletSales from './controller/adminImportOutletSales';
import adminImportOwnerCosts from './controller/adminImportOwnerCosts';
import adminLinkCode from './controller/adminLinkCode';
import adminMergeWine from './controller/adminMergeWine';
import adminPullOutletStock from './controller/adminPullOutletStock';
import adminReattributeMonth from './controller/adminReattributeMonth';
import adminRemoveAdjustment from './controller/adminRemoveAdjustment';
import adminRemovePartnerAdjustment from './controller/adminRemovePartnerAdjustment';
import adminSearchWines from './controller/adminSearchWines';
import adminSetInvoiceOwner from './controller/adminSetInvoiceOwner';
import adminSetInvoiceType from './controller/adminSetInvoiceType';
import adminSetOpeningLine from './controller/adminSetOpeningLine';
import adminSetOwnerPaidOn from './controller/adminSetOwnerPaidOn';
import adminSetOwnerPartner from './controller/adminSetOwnerPartner';
import adminSetWineBought from './controller/adminSetWineBought';
import adminSetWineClosed from './controller/adminSetWineClosed';
import adminSetWineLanded from './controller/adminSetWineLanded';
import adminSetWineOwner from './controller/adminSetWineOwner';
import adminSplitOutrightLine from './controller/adminSplitOutrightLine';
import adminSyncBills from './controller/adminSyncBills';
import adminSyncOutFromZoho from './controller/adminSyncOutFromZoho';
import staffGetDailySales from './controller/staffGetDailySales';
import staffSendDailySales from './controller/staffSendDailySales';

/**
 * Distribution — our wine placed with a retail outlet, and whose it is
 *
 * Four positions per wine: what went Out to the outlet, what they still Hold,
 * what they Sold, and what the owner has Billed us. The unit carrying the rules
 * is the arrangement — this owner's wine, at this outlet, on these terms —
 * because Crurated are open-ended at City Drinks and 90 days at The Bottle
 * Store.
 *
 * Named for distribution rather than consignment because `_consignment` is
 * already the cellar programme: wine taken from private clients to sell on
 * their behalf. Both are consignment in the trade sense and they are opposite
 * directions of it, so the names have to separate them.
 *
 * Separate from `triangulation`, which reconciles Crurated's warehouse stock
 * and stays in service until this is proven against real months.
 */
const distributionRouter = createTRPCRouter({
  admin: createTRPCRouter({
    addAdjustment: adminAddAdjustment,
    approveMonth: adminApproveMonth,
    autoLinkCodes: adminAutoLinkCodes,
    confirmOutrightOwner: adminConfirmOutrightOwner,
    splitOutrightLine: adminSplitOutrightLine,
    getPartnerStatements: adminGetPartnerStatements,
    exportSettlement: adminExportSettlement,
    getSettlement: adminGetSettlement,
    removeAdjustment: adminRemoveAdjustment,
    confirmSale: adminConfirmSale,
    deriveSold: adminDeriveSold,
    exportStatement: adminExportStatement,
    getBalances: adminGetBalances,
    getCodeSuggestions: adminGetCodeSuggestions,
    linkCode: adminLinkCode,
    mergeWine: adminMergeWine,
    importOutletSales: adminImportOutletSales,
    getDuplicateWines: adminGetDuplicateWines,
    getInvoices: adminGetInvoices,
    getLineDuplicates: adminGetLineDuplicates,
    importOutletCodes: adminImportOutletCodes,
    importOwnerCosts: adminImportOwnerCosts,
    reattributeMonth: adminReattributeMonth,
    setInvoiceType: adminSetInvoiceType,
    getMonthSummary: adminGetMonthSummary,
    getOwed: adminGetOwed,
    getUnmatchedLines: adminGetUnmatchedLines,
    getSetup: adminGetSetup,
    getStatement: adminGetStatement,
    pullOutletStock: adminPullOutletStock,
    searchWines: adminSearchWines,
    setInvoiceOwner: adminSetInvoiceOwner,
    setWineBought: adminSetWineBought,
    setWineLanded: adminSetWineLanded,
    setWineClosed: adminSetWineClosed,
    setWineOwner: adminSetWineOwner,
    setOwnerPaidOn: adminSetOwnerPaidOn,
    setOpeningLine: adminSetOpeningLine,
    addPartnerAdjustment: adminAddPartnerAdjustment,
    removePartnerAdjustment: adminRemovePartnerAdjustment,
    setOwnerPartner: adminSetOwnerPartner,
    syncBills: adminSyncBills,
    syncOutFromZoho: adminSyncOutFromZoho,
  }),
  /* C&C staff only, not every admin: see utils/isStaff */
  staff: createTRPCRouter({
    getDailySales: staffGetDailySales,
    sendDailySales: staffSendDailySales,
  }),
});

export default distributionRouter;
