import { createTRPCRouter } from '@/lib/trpc/trpc';

import adminAcceptQuote from './controller/adminAcceptQuote';
import adminAddExportDocument from './controller/adminAddExportDocument';
import adminAddGroupCostLine from './controller/adminAddGroupCostLine';
import adminAddItem from './controller/adminAddItem';
import adminAddShipmentCostLine from './controller/adminAddShipmentCostLine';
import adminAssignItemsOwner from './controller/adminAssignItemsOwner';
import adminAssignQuoteRequest from './controller/adminAssignQuoteRequest';
import adminAutoAssignHsCodes from './controller/adminAutoAssignHsCodes';
import adminAutoMatchLwins from './controller/adminAutoMatchLwins';
import adminBackfillItemDetails from './controller/adminBackfillItemDetails';
import adminCalculateLandedCost from './controller/adminCalculateLandedCost';
import adminCalculateShipmentGroup from './controller/adminCalculateShipmentGroup';
import adminClearShipmentItems from './controller/adminClearShipmentItems';
import adminCompareQuotes from './controller/adminCompareQuotes';
import adminConfirmDeclaredTotals from './controller/adminConfirmDeclaredTotals';
import adminCreate from './controller/adminCreate';
import adminCreateExportJob from './controller/adminCreateExportJob';
import adminCreateForwarder from './controller/adminCreateForwarder';
import adminCreateQuote from './controller/adminCreateQuote';
import adminCreateQuoteRequest from './controller/adminCreateQuoteRequest';
import adminCreateShipmentGroup from './controller/adminCreateShipmentGroup';
import adminDeleteDocument from './controller/adminDeleteDocument';
import adminDeleteGroupCostLine from './controller/adminDeleteGroupCostLine';
import adminDeleteGroupDocument from './controller/adminDeleteGroupDocument';
import adminDeleteShipment from './controller/adminDeleteShipment';
import adminDeleteShipmentCostLine from './controller/adminDeleteShipmentCostLine';
import adminDeleteShipmentGroup from './controller/adminDeleteShipmentGroup';
import adminExportLandedCostExcel from './controller/adminExportLandedCostExcel';
import adminExtractDocument from './controller/adminExtractDocument';
import adminExtractQuote from './controller/adminExtractQuote';
import adminExtractSheet from './controller/adminExtractSheet';
import adminExtractShipmentInvoice from './controller/adminExtractShipmentInvoice';
import adminFindLwinMismatches from './controller/adminFindLwinMismatches';
import adminFixShipmentItemCases from './controller/adminFixShipmentItemCases';
import adminGenerateInboundDeliveryNote from './controller/adminGenerateInboundDeliveryNote';
import adminGetAttention from './controller/adminGetAttention';
import adminGetDashboardMetrics from './controller/adminGetDashboardMetrics';
import adminGetDocumentCompliance from './controller/adminGetDocumentCompliance';
import adminGetExportJob from './controller/adminGetExportJob';
import adminGetExportJobs from './controller/adminGetExportJobs';
import adminGetForwarders from './controller/adminGetForwarders';
import adminGetHillebrandEvents from './controller/adminGetHillebrandEvents';
import adminGetInvoices from './controller/adminGetInvoices';
import adminGetLandedCostReport from './controller/adminGetLandedCostReport';
import adminGetMany from './controller/adminGetMany';
import adminGetOne from './controller/adminGetOne';
import adminGetQuote from './controller/adminGetQuote';
import adminGetQuoteRequest from './controller/adminGetQuoteRequest';
import adminGetQuoteRequestDraft from './controller/adminGetQuoteRequestDraft';
import adminGetQuoteRequests from './controller/adminGetQuoteRequests';
import adminGetQuotes from './controller/adminGetQuotes';
import adminGetReportMetrics from './controller/adminGetReportMetrics';
import adminGetRouteOptions from './controller/adminGetRouteOptions';
import adminGetShipmentGroup from './controller/adminGetShipmentGroup';
import adminGetShipmentGroups from './controller/adminGetShipmentGroups';
import adminGetShipmentPreAdviceFile from './controller/adminGetShipmentPreAdviceFile';
import adminGetTeam from './controller/adminGetTeam';
import adminGetTeamBoard from './controller/adminGetTeamBoard';
import adminGetUaeArrivalRateCard from './controller/adminGetUaeArrivalRateCard';
import adminImportExtractedItems from './controller/adminImportExtractedItems';
import adminImportForwarders from './controller/adminImportForwarders';
import adminLogUpdate from './controller/adminLogUpdate';
import adminMarkRequestRecipients from './controller/adminMarkRequestRecipients';
import adminOpenRequestJob from './controller/adminOpenRequestJob';
import adminParseGroupInvoice from './controller/adminParseGroupInvoice';
import adminRejectQuote from './controller/adminRejectQuote';
import adminRemoveItem from './controller/adminRemoveItem';
import adminReorderItems from './controller/adminReorderItems';
import adminRepriceFromTotals from './controller/adminRepriceFromTotals';
import adminSaveBond from './controller/adminSaveBond';
import adminSearchZohoInvoices from './controller/adminSearchZohoInvoices';
import adminSendClientQuote from './controller/adminSendClientQuote';
import adminSendFreightEmails from './controller/adminSendFreightEmails';
import adminSetClientPrice from './controller/adminSetClientPrice';
import adminSetGroupInvoiceVendor from './controller/adminSetGroupInvoiceVendor';
import adminSetRequestRecipients from './controller/adminSetRequestRecipients';
import adminSetShipmentFx from './controller/adminSetShipmentFx';
import adminSetUaeArrivalRateCard from './controller/adminSetUaeArrivalRateCard';
import adminSplitItemPack from './controller/adminSplitItemPack';
import adminSyncHillebrand from './controller/adminSyncHillebrand';
import adminSyncHillebrandDocuments from './controller/adminSyncHillebrandDocuments';
import adminSyncHillebrandInvoices from './controller/adminSyncHillebrandInvoices';
import adminSyncItemsToZoho from './controller/adminSyncItemsToZoho';
import adminUpdate from './controller/adminUpdate';
import adminUpdateDocumentExpiry from './controller/adminUpdateDocumentExpiry';
import adminUpdateExportJob from './controller/adminUpdateExportJob';
import adminUpdateForwarder from './controller/adminUpdateForwarder';
import adminUpdateGroupCostLine from './controller/adminUpdateGroupCostLine';
import adminUpdateItem from './controller/adminUpdateItem';
import adminUpdateQuote from './controller/adminUpdateQuote';
import adminUpdateQuoteRequest from './controller/adminUpdateQuoteRequest';
import adminUpdateShipmentGroup from './controller/adminUpdateShipmentGroup';
import adminUpdateStatus from './controller/adminUpdateStatus';
import adminUploadDocument from './controller/adminUploadDocument';
import adminUploadGroupDocument from './controller/adminUploadGroupDocument';
import adminUploadQuoteAttachment from './controller/adminUploadQuoteAttachment';
import adminUploadQuoteRequestAttachment from './controller/adminUploadQuoteRequestAttachment';
import partnerGetMany from './controller/partnerGetMany';
import partnerGetOne from './controller/partnerGetOne';
import partnerUploadDocument from './controller/partnerUploadDocument';

const adminRouter = createTRPCRouter({
  // Dashboard
  getDashboardMetrics: adminGetDashboardMetrics,
  // Exceptions for the dashboard, grouped by reason
  getAttention: adminGetAttention,

  // Shipment CRUD
  create: adminCreate,
  getMany: adminGetMany,
  getOne: adminGetOne,
  update: adminUpdate,
  updateStatus: adminUpdateStatus,
  // Status, ETA, next action and owner in one save, from the quick update
  logUpdate: adminLogUpdate,
  // Who can own a next action
  getTeam: adminGetTeam,
  // Board health, no news, arriving and next actions per owner, at a glance
  getTeamBoard: adminGetTeamBoard,
  delete: adminDeleteShipment,
  // Coterie Vaults (Vision EDI) pre-advice XML for goods coming into the UK bond; builds, never sends
  getPreAdviceFile: adminGetShipmentPreAdviceFile,

  // Items
  addItem: adminAddItem,
  autoMatchLwins: adminAutoMatchLwins,
  findLwinMismatches: adminFindLwinMismatches,
  clearShipmentItems: adminClearShipmentItems,
  setShipmentFx: adminSetShipmentFx,
  updateItem: adminUpdateItem,
  assignItemsOwner: adminAssignItemsOwner,
  removeItem: adminRemoveItem,
  splitItemPack: adminSplitItemPack,
  reorderItems: adminReorderItems,
  syncItemsToZoho: adminSyncItemsToZoho,
  autoAssignHsCodes: adminAutoAssignHsCodes,
  backfillItemDetails: adminBackfillItemDetails,
  repriceFromTotals: adminRepriceFromTotals,

  // Documents
  uploadDocument: adminUploadDocument,
  deleteDocument: adminDeleteDocument,
  updateDocumentExpiry: adminUpdateDocumentExpiry,

  // Landed cost
  calculateLandedCost: adminCalculateLandedCost,
  extractSheet: adminExtractSheet,
  extractShipmentInvoice: adminExtractShipmentInvoice,
  generateInboundDeliveryNote: adminGenerateInboundDeliveryNote,
  addShipmentCostLine: adminAddShipmentCostLine,
  deleteShipmentCostLine: adminDeleteShipmentCostLine,

  // Consolidation groups (share freight/logistics costs across shipments)
  groups: createTRPCRouter({
    create: adminCreateShipmentGroup,
    getMany: adminGetShipmentGroups,
    getOne: adminGetShipmentGroup,
    update: adminUpdateShipmentGroup,
    calculate: adminCalculateShipmentGroup,
    delete: adminDeleteShipmentGroup,
    addCostLine: adminAddGroupCostLine,
    updateCostLine: adminUpdateGroupCostLine,
    deleteCostLine: adminDeleteGroupCostLine,
    setInvoiceVendor: adminSetGroupInvoiceVendor,
    parseInvoice: adminParseGroupInvoice,
    uploadDocument: adminUploadGroupDocument,
    deleteDocument: adminDeleteGroupDocument,
  }),

  // Export jobs (EXP-CNC numbers), with the movement bond on bonded transfers
  exports: createTRPCRouter({
    getMany: adminGetExportJobs,
    getOne: adminGetExportJob,
    create: adminCreateExportJob,
    update: adminUpdateExportJob,
    searchZohoInvoices: adminSearchZohoInvoices,
    saveBond: adminSaveBond,
    addDocument: adminAddExportDocument,
  }),

  // Invoices
  getInvoices: adminGetInvoices,

  // Hillebrand sync
  syncHillebrand: adminSyncHillebrand,
  syncHillebrandInvoices: adminSyncHillebrandInvoices,
  syncHillebrandDocuments: adminSyncHillebrandDocuments,
  getHillebrandEvents: adminGetHillebrandEvents,

  // Reports
  getReportMetrics: adminGetReportMetrics,
  getDocumentCompliance: adminGetDocumentCompliance,
  getLandedCostReport: adminGetLandedCostReport,

  // Exports
  exportLandedCostExcel: adminExportLandedCostExcel,

  // Tools
  extractDocument: adminExtractDocument,
  importExtractedItems: adminImportExtractedItems,
  // Reconcile what we read against what the paperwork declares
  confirmDeclaredTotals: adminConfirmDeclaredTotals,
  fixShipmentItemCases: adminFixShipmentItemCases,

  // Quotes
  quotes: createTRPCRouter({
    create: adminCreateQuote,
    update: adminUpdateQuote,
    getMany: adminGetQuotes,
    getOne: adminGetQuote,
    accept: adminAcceptQuote,
    reject: adminRejectQuote,
    compare: adminCompareQuotes,
    extract: adminExtractQuote,
    uploadAttachment: adminUploadQuoteAttachment,
    // The UAE customs and handling charges added to every quote into the UAE
    arrivalRateCard: adminGetUaeArrivalRateCard,
    setArrivalRateCard: adminSetUaeArrivalRateCard,
  }),

  // Forwarders on file, built from the quotes they send
  forwarders: createTRPCRouter({
    getMany: adminGetForwarders,
    create: adminCreateForwarder,
    update: adminUpdateForwarder,
    import: adminImportForwarders,
  }),

  // Quote Requests
  requests: createTRPCRouter({
    create: adminCreateQuoteRequest,
    update: adminUpdateQuoteRequest,
    getMany: adminGetQuoteRequests,
    getOne: adminGetQuoteRequest,
    assign: adminAssignQuoteRequest,
    uploadAttachment: adminUploadQuoteRequestAttachment,
    draftFromSource: adminGetQuoteRequestDraft,
    routeOptions: adminGetRouteOptions,
    setRecipients: adminSetRequestRecipients,
    markRecipients: adminMarkRequestRecipients,
    setClientPrice: adminSetClientPrice,
    openJob: adminOpenRequestJob,
    sendEmails: adminSendFreightEmails,
    sendClientQuote: adminSendClientQuote,
  }),
});

const partnerRouter = createTRPCRouter({
  getMany: partnerGetMany,
  getOne: partnerGetOne,
  uploadDocument: partnerUploadDocument,
});

const logisticsRouter = createTRPCRouter({
  admin: adminRouter,
  partner: partnerRouter,
});

export default logisticsRouter;
