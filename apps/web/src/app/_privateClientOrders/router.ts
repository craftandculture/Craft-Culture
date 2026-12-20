import adminGetWarehouseUpdateSettings from '@/app/_warehouseUpdates/controller/adminGetWarehouseUpdateSettings';
import adminSendPartnerSummaryCopy from '@/app/_warehouseUpdates/controller/adminSendPartnerSummaryCopy';
import adminSendPartnerSummaryNow from '@/app/_warehouseUpdates/controller/adminSendPartnerSummaryNow';
import adminSetWarehouseUpdateSettings from '@/app/_warehouseUpdates/controller/adminSetWarehouseUpdateSettings';
import { createTRPCRouter } from '@/lib/trpc/trpc';

import adminAddItem from './controller/adminAddItem';
import adminAddNote from './controller/adminAddNote';
import adminBulkAssignDistributor from './controller/adminBulkAssignDistributor';
import adminBulkUpdateStockStatus from './controller/adminBulkUpdateStockStatus';
import adminCloneOrder from './controller/adminCloneOrder';
import adminClonePreview from './controller/adminClonePreview';
import adminCreate from './controller/adminCreate';
import adminCreateZohoSalesOrder from './controller/adminCreateZohoSalesOrder';
import adminDashboard from './controller/adminDashboard';
import adminDelete from './controller/adminDelete';
import adminEditPaymentRecord from './controller/adminEditPaymentRecord';
import adminGetMany from './controller/adminGetMany';
import adminGetOne from './controller/adminGetOne';
import adminGetOrderEmails from './controller/adminGetOrderEmails';
import adminGetOrderInvoicing from './controller/adminGetOrderInvoicing';
import adminGetSubscriptionBoxes from './controller/adminGetSubscriptionBoxes';
import adminGetWmsStockForOrder from './controller/adminGetWmsStockForOrder';
import adminMarkDeliveredInvoicePending from './controller/adminMarkDeliveredInvoicePending';
import adminMarkPartnerPaid from './controller/adminMarkPartnerPaid';
import adminMarkPayment from './controller/adminMarkPayment';
import adminMatchStockLwins from './controller/adminMatchStockLwins';
import adminPreviewZohoSalesOrder from './controller/adminPreviewZohoSalesOrder';
import adminRecordManualInvoice from './controller/adminRecordManualInvoice';
import adminRemoveItem from './controller/adminRemoveItem';
import adminResetItemInvoicing from './controller/adminResetItemInvoicing';
import adminSetClientOwnsWine from './controller/adminSetClientOwnsWine';
import adminSetDistributorSku from './controller/adminSetDistributorSku';
import adminSetOrderEmailMode from './controller/adminSetOrderEmailMode';
import adminSetPartnerPaidDate from './controller/adminSetPartnerPaidDate';
import adminSetPricing from './controller/adminSetPricing';
import adminSetSubscriptionBox from './controller/adminSetSubscriptionBox';
import adminUnlinkZohoSalesOrder from './controller/adminUnlinkZohoSalesOrder';
import adminUpdateItem from './controller/adminUpdateItem';
import adminUpdateNotes from './controller/adminUpdateNotes';
import adminUpdateStatus from './controller/adminUpdateStatus';
import checkLocalStock from './controller/checkLocalStock';
import distributorAddNote from './controller/distributorAddNote';
import distributorConfirmPayment from './controller/distributorConfirmPayment';
import distributorConfirmStockReceipt from './controller/distributorConfirmStockReceipt';
import distributorDashboard from './controller/distributorDashboard';
import distributorGetMany from './controller/distributorGetMany';
import distributorGetOne from './controller/distributorGetOne';
import distributorResendProformaInvoice from './controller/distributorResendProformaInvoice';
import distributorSetSku from './controller/distributorSetSku';
import distributorUpdateStatus from './controller/distributorUpdateStatus';
import distributorUploadDeliveryPhoto from './controller/distributorUploadDeliveryPhoto';
import documentsDelete from './controller/documentsDelete';
import documentsExtract from './controller/documentsExtract';
import documentsExtractInline from './controller/documentsExtractInline';
import documentsGetMany from './controller/documentsGetMany';
import documentsUpload from './controller/documentsUpload';
import getPartnerWmsStock from './controller/getPartnerWmsStock';
import itemsAdd from './controller/itemsAdd';
import itemsBulkUpdateStockStatus from './controller/itemsBulkUpdateStockStatus';
import itemsRemove from './controller/itemsRemove';
import itemsUpdate from './controller/itemsUpdate';
import itemsUpdateStockStatus from './controller/itemsUpdateStockStatus';
import matchExtractedToLocalStock from './controller/matchExtractedToLocalStock';
import ordersAddNote from './controller/ordersAddNote';
import ordersAdminResetVerification from './controller/ordersAdminResetVerification';
import ordersApprove from './controller/ordersApprove';
import ordersApproveRevisions from './controller/ordersApproveRevisions';
import ordersAssignDistributor from './controller/ordersAssignDistributor';
import ordersCancel from './controller/ordersCancel';
import ordersClone from './controller/ordersClone';
import ordersClonePreview from './controller/ordersClonePreview';
import ordersCreate from './controller/ordersCreate';
import ordersDistributorPaymentVerification from './controller/ordersDistributorPaymentVerification';
import ordersDistributorUnlockSuspended from './controller/ordersDistributorUnlockSuspended';
import ordersDistributorVerification from './controller/ordersDistributorVerification';
import ordersGetMany from './controller/ordersGetMany';
import ordersGetOne from './controller/ordersGetOne';
import ordersGetSubscriptionBoxes from './controller/ordersGetSubscriptionBoxes';
import ordersLogContactAttempt from './controller/ordersLogContactAttempt';
import ordersMarkDelivered from './controller/ordersMarkDelivered';
import ordersMarkInTransit from './controller/ordersMarkInTransit';
import ordersPartnerAcknowledgeInvoice from './controller/ordersPartnerAcknowledgeInvoice';
import ordersPartnerReinitiateVerification from './controller/ordersPartnerReinitiateVerification';
import ordersPartnerVerification from './controller/ordersPartnerVerification';
import ordersRequestRevision from './controller/ordersRequestRevision';
import ordersScheduleDelivery from './controller/ordersScheduleDelivery';
import ordersSetPartnerReference from './controller/ordersSetPartnerReference';
import ordersSetSubscriptionBox from './controller/ordersSetSubscriptionBox';
import ordersSubmit from './controller/ordersSubmit';
import ordersSubscriptionAccess from './controller/ordersSubscriptionAccess';
import partnerDashboard from './controller/partnerDashboard';
import partnerGetStockSource from './controller/partnerGetStockSource';
import paymentsConfirm from './controller/paymentsConfirm';

const privateClientOrdersRouter = createTRPCRouter({
  // Order CRUD (wine partner)
  create: ordersCreate,
  getMany: ordersGetMany,
  getOne: ordersGetOne,
  submit: ordersSubmit,
  cancel: ordersCancel,
  approveRevisions: ordersApproveRevisions,
  partnerVerification: ordersPartnerVerification,
  partnerReinitiateVerification: ordersPartnerReinitiateVerification,
  partnerAcknowledgeInvoice: ordersPartnerAcknowledgeInvoice,

  // Notes on the timeline, for the other parties
  addNote: ordersAddNote,

  // Subscription boxes (partners running a club)
  subscriptionAccess: ordersSubscriptionAccess,
  clone: ordersClone,
  clonePreview: ordersClonePreview,
  setSubscriptionBox: ordersSetSubscriptionBox,
  setPartnerReference: ordersSetPartnerReference,
  getSubscriptionBoxes: ordersGetSubscriptionBoxes,

  // Line item management (wine partner)
  addItem: itemsAdd,
  updateItem: itemsUpdate,
  removeItem: itemsRemove,

  // Document management
  uploadDocument: documentsUpload,
  getDocuments: documentsGetMany,
  deleteDocument: documentsDelete,
  extractDocument: documentsExtract,
  extractDocumentInline: documentsExtractInline,
  matchExtractedToLocalStock,

  // Payment management
  confirmPayment: paymentsConfirm,

  // Partner dashboard
  partnerDashboard,
  partnerGetStockSource,
  partnerWmsStock: getPartnerWmsStock,

  // Admin procedures
  adminDashboard,
  adminCreate,
  adminCloneOrder,
  adminClonePreview,
  adminSetSubscriptionBox,
  adminSetDistributorSku,
  adminGetSubscriptionBoxes,
  adminAddItem,
  adminAddNote,
  adminBulkAssignDistributor,
  adminBulkUpdateStockStatus,
  adminMatchStockLwins,
  adminSetClientOwnsWine,
  adminSetPricing,
  adminUpdateItem,
  adminUpdateNotes,
  adminRemoveItem,
  adminGetMany,
  adminGetOne,
  adminUpdateStatus,
  adminDelete,
  adminApprove: ordersApprove,
  adminRequestRevision: ordersRequestRevision,
  adminAssignDistributor: ordersAssignDistributor,
  adminResetVerification: ordersAdminResetVerification,
  adminMarkPartnerPaid,
  adminSetPartnerPaidDate,
  // Date and reference of a recorded distributor or partner payment
  adminEditPaymentRecord,
  // Order emails to partners and distributors: the switch and the outbox
  adminGetOrderEmails,
  adminSetOrderEmailMode,
  adminGetWarehouseUpdateSettings,
  adminSetWarehouseUpdateSettings,
  adminSendPartnerSummaryNow,
  adminSendPartnerSummaryCopy,
  // Manual invoicing of delivered lines
  adminGetOrderInvoicing,
  adminMarkDeliveredInvoicePending,
  adminRecordManualInvoice,
  adminResetItemInvoicing,
  adminMarkPayment,
  itemsUpdateStockStatus,
  itemsBulkUpdateStockStatus,
  checkLocalStock,
  adminWmsStock: adminGetWmsStockForOrder,

  // PCO → Zoho sales order
  adminPreviewZohoSalesOrder,
  adminCreateZohoSalesOrder,
  adminUnlinkZohoSalesOrder,

  // Distributor procedures
  distributorDashboard,
  distributorGetMany,
  distributorGetOne,
  distributorUpdateStatus,
  distributorConfirmPayment,
  distributorVerification: ordersDistributorVerification,
  distributorPaymentVerification: ordersDistributorPaymentVerification,
  distributorUnlockSuspended: ordersDistributorUnlockSuspended,
  distributorConfirmStockReceipt,
  distributorUploadDeliveryPhoto,
  distributorResendProformaInvoice,
  distributorSetSku,
  distributorAddNote,

  // Delivery workflow (distributor)
  logContactAttempt: ordersLogContactAttempt,
  scheduleDelivery: ordersScheduleDelivery,
  markInTransit: ordersMarkInTransit,
  markDelivered: ordersMarkDelivered,
});

export default privateClientOrdersRouter;
