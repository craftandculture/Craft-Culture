import getLondonInBond from '@/app/_winelabs/controller/getLondonInBond';
import inBondByVenue from '@/app/_winelabs/controller/inBondByVenue';
import inBondListings from '@/app/_winelabs/controller/inBondListings';
import priceSheetLines from '@/app/_winelabs/controller/priceSheetLines';
import probeWinelabs from '@/app/_winelabs/controller/probeWinelabs';
import refreshLondonInBond from '@/app/_winelabs/controller/refreshLondonInBond';
import { createTRPCRouter } from '@/lib/trpc/trpc';

import adminAddBay from './controller/adminAddBay';
import adminAddCaseToPallet from './controller/adminAddCaseToPallet';
import adminAddOrdersToBatch from './controller/adminAddOrdersToBatch';
import adminAddRepackPhoto from './controller/adminAddRepackPhoto';
import adminAddToStock from './controller/adminAddToStock';
import adminAddZohoOrdersToBatch from './controller/adminAddZohoOrdersToBatch';
import adminAdjustStockQuantity from './controller/adminAdjustStockQuantity';
import adminAssignPickList from './controller/adminAssignPickList';
import adminAutoFixStock from './controller/adminAutoFixStock';
import adminAutoPopulateImportPrice from './controller/adminAutoPopulateImportPrice';
import adminBackfillStockDetails from './controller/adminBackfillStockDetails';
import adminBatchCreateLocations from './controller/adminBatchCreateLocations';
import adminBulkApplyMargin from './controller/adminBulkApplyMargin';
import adminChangeTakeOutReason from './controller/adminChangeTakeOutReason';
import adminCompleteCycleCount from './controller/adminCompleteCycleCount';
import adminCompletePickList from './controller/adminCompletePickList';
import adminCorrectMovementRecord from './controller/adminCorrectMovementRecord';
import adminCorrectPackConfig from './controller/adminCorrectPackConfig';
import adminCorrectPickSource from './controller/adminCorrectPickSource';
import adminCreateCaseLabels from './controller/adminCreateCaseLabels';
import adminCreateCycleCount from './controller/adminCreateCycleCount';
import adminCreateDispatchBatch from './controller/adminCreateDispatchBatch';
import adminCreateLocation from './controller/adminCreateLocation';
import adminCreatePallet from './controller/adminCreatePallet';
import adminCreatePickList from './controller/adminCreatePickList';
import adminCreateSpecialLocation from './controller/adminCreateSpecialLocation';
import adminDeleteBay from './controller/adminDeleteBay';
import adminDeletePickList from './controller/adminDeletePickList';
import adminDeleteReceivingDraft from './controller/adminDeleteReceivingDraft';
import adminDeleteStockRecord from './controller/adminDeleteStockRecord';
import adminDispatchPallet from './controller/adminDispatchPallet';
import adminDissolvePallet from './controller/adminDissolvePallet';
import adminFinalizeReceiving from './controller/adminFinalizeReceiving';
import adminFindPackMismatches from './controller/adminFindPackMismatches';
import adminGenerateDeliveryNote from './controller/adminGenerateDeliveryNote';
import adminGetActivityByOwner from './controller/adminGetActivityByOwner';
import adminGetAllStockRecords from './controller/adminGetAllStockRecords';
import adminGetBayDetails from './controller/adminGetBayDetails';
import adminGetBayTotems from './controller/adminGetBayTotems';
import adminGetBulkPricing from './controller/adminGetBulkPricing';
import adminGetCaseByBarcode from './controller/adminGetCaseByBarcode';
import adminGetCaseLabels from './controller/adminGetCaseLabels';
import adminGetCycleCount from './controller/adminGetCycleCount';
import adminGetCycleCounts from './controller/adminGetCycleCounts';
import adminGetDispatchBatch from './controller/adminGetDispatchBatch';
import adminGetDispatchBatches from './controller/adminGetDispatchBatches';
import adminGetDispatchDistributors from './controller/adminGetDispatchDistributors';
import adminGetExpiringStock from './controller/adminGetExpiringStock';
import adminGetHiddenLabelOwners from './controller/adminGetHiddenLabelOwners';
import adminGetInboundStock from './controller/adminGetInboundStock';
import adminGetLocation from './controller/adminGetLocation';
import adminGetLocationByBarcode from './controller/adminGetLocationByBarcode';
import adminGetLocationLabels from './controller/adminGetLocationLabels';
import adminGetLocations from './controller/adminGetLocations';
import adminGetMovementHistory from './controller/adminGetMovementHistory';
import adminGetOrderReservations from './controller/adminGetOrderReservations';
import adminGetOwnerOutflows from './controller/adminGetOwnerOutflows';
import adminGetOwnerPricing from './controller/adminGetOwnerPricing';
import adminGetOwnerPricingSettings from './controller/adminGetOwnerPricingSettings';
import adminGetPallet from './controller/adminGetPallet';
import adminGetPalletByBarcode from './controller/adminGetPalletByBarcode';
import adminGetPalletLabel from './controller/adminGetPalletLabel';
import adminGetPallets from './controller/adminGetPallets';
import adminGetPartnerRequests from './controller/adminGetPartnerRequests';
import adminGetPendingShipments from './controller/adminGetPendingShipments';
import adminGetPickList from './controller/adminGetPickList';
import adminGetPickLists from './controller/adminGetPickLists';
import adminGetPricingBands from './controller/adminGetPricingBands';
import adminGetPricingChanges from './controller/adminGetPricingChanges';
import adminGetPricingProducts from './controller/adminGetPricingProducts';
import adminGetProductPricing from './controller/adminGetProductPricing';
import adminGetReceivingDraft from './controller/adminGetReceivingDraft';
import adminGetRepacks from './controller/adminGetRepacks';
import adminGetShipmentForReceiving from './controller/adminGetShipmentForReceiving';
import adminGetSplitCasePicks from './controller/adminGetSplitCasePicks';
import adminGetStockAtLocation from './controller/adminGetStockAtLocation';
import adminGetStockByOwner from './controller/adminGetStockByOwner';
import adminGetStockByProduct from './controller/adminGetStockByProduct';
import adminGetStockCommitments from './controller/adminGetStockCommitments';
import adminGetStockLookalikes from './controller/adminGetStockLookalikes';
import adminGetStockOverview from './controller/adminGetStockOverview';
import adminGetStockReservations from './controller/adminGetStockReservations';
import adminGetWineColours from './controller/adminGetWineColours';
import adminHealthCheckDb from './controller/adminHealthCheckDb';
import adminHealthCheckZoho from './controller/adminHealthCheckZoho';
import adminImportStock from './controller/adminImportStock';
import adminMarkLabelsPrinted from './controller/adminMarkLabelsPrinted';
import adminMovePallet from './controller/adminMovePallet';
import adminPickItem from './controller/adminPickItem';
import adminPrintStockLabel from './controller/adminPrintStockLabel';
import adminQuickDispatch from './controller/adminQuickDispatch';
import adminRebuildStockFromMovements from './controller/adminRebuildStockFromMovements';
import adminReceiveShipmentItem from './controller/adminReceiveShipmentItem';
import adminReconcileCycleCount from './controller/adminReconcileCycleCount';
import adminReconcileStock from './controller/adminReconcileStock';
import adminRecordCorrectionAsTakeOut from './controller/adminRecordCorrectionAsTakeOut';
import adminRecordCycleCountItem from './controller/adminRecordCycleCountItem';
import adminReleaseReservation from './controller/adminReleaseReservation';
import adminRemoveCaseFromPallet from './controller/adminRemoveCaseFromPallet';
import adminRemoveMistakenMovements from './controller/adminRemoveMistakenMovements';
import adminRemoveOrderFromBatch from './controller/adminRemoveOrderFromBatch';
import adminReopenShortPick from './controller/adminReopenShortPick';
import adminRepack from './controller/adminRepack';
import adminRepairStockAvailability from './controller/adminRepairStockAvailability';
import adminRepairStockCounters from './controller/adminRepairStockCounters';
import adminReprintCaseLabels from './controller/adminReprintCaseLabels';
import adminResendPickListPost from './controller/adminResendPickListPost';
import adminResendShipmentPost from './controller/adminResendShipmentPost';
import adminReserveStock from './controller/adminReserveStock';
import adminResolvePartnerRequest from './controller/adminResolvePartnerRequest';
import adminResolvePcoOrder from './controller/adminResolvePcoOrder';
import adminResyncPickList from './controller/adminResyncPickList';
import adminReturnPickToStock from './controller/adminReturnPickToStock';
import adminReverseRepack from './controller/adminReverseRepack';
import adminSaveReceivingDraft from './controller/adminSaveReceivingDraft';
import adminSealPallet from './controller/adminSealPallet';
import adminSearchStock from './controller/adminSearchStock';
import adminSearchStockRows from './controller/adminSearchStockRows';
import adminSetCostOverride from './controller/adminSetCostOverride';
import adminSetImportPrice from './controller/adminSetImportPrice';
import adminSetInboundAvailability from './controller/adminSetInboundAvailability';
import adminSetLineLogistics from './controller/adminSetLineLogistics';
import adminSetLineMargins from './controller/adminSetLineMargins';
import adminSetOwnerPricing from './controller/adminSetOwnerPricing';
import adminSetOwnerPricingSettings from './controller/adminSetOwnerPricingSettings';
import adminSetOwnerStockForSale from './controller/adminSetOwnerStockForSale';
import adminSetPricingBands from './controller/adminSetPricingBands';
import adminSetPricingRelease from './controller/adminSetPricingRelease';
import adminSetSellingPrice from './controller/adminSetSellingPrice';
import adminSetSellMargin from './controller/adminSetSellMargin';
import adminSetStockForSale from './controller/adminSetStockForSale';
import adminSetTransferPrice from './controller/adminSetTransferPrice';
import adminSetWineColour from './controller/adminSetWineColour';
import adminSetWineDetails from './controller/adminSetWineDetails';
import adminShipShortRemainder from './controller/adminShipShortRemainder';
import adminStartCycleCount from './controller/adminStartCycleCount';
import adminSyncStockToZoho from './controller/adminSyncStockToZoho';
import adminTakeOutOfStock from './controller/adminTakeOutOfStock';
import adminTransferOwnership from './controller/adminTransferOwnership';
import adminTransferStock from './controller/adminTransferStock';
import adminUnsealPallet from './controller/adminUnsealPallet';
import adminUpdateBatchStatus from './controller/adminUpdateBatchStatus';
import adminUpdateBay from './controller/adminUpdateBay';
import adminUpdateLocation from './controller/adminUpdateLocation';
import adminUpdateProductName from './controller/adminUpdateProductName';
import adminUpdateStockBoe from './controller/adminUpdateStockBoe';
import adminUploadReceivingPhoto from './controller/adminUploadReceivingPhoto';
import adminValidateImportItems from './controller/adminValidateImportItems';
import adminWarehouseFeedStatus from './controller/adminWarehouseFeedStatus';
import deviceGetBayTotems from './controller/deviceGetBayTotems';
import deviceGetLocationLabels from './controller/deviceGetLocationLabels';
import partnerGetMovements from './controller/partnerGetMovements';
import partnerGetStock from './controller/partnerGetStock';
import partnerRequestConditionReport from './controller/partnerRequestConditionReport';

const locationsRouter = createTRPCRouter({
  create: adminCreateLocation,
  createSpecial: adminCreateSpecialLocation,
  batchCreate: adminBatchCreateLocations,
  addBay: adminAddBay,
  deleteBay: adminDeleteBay,
  getBayDetails: adminGetBayDetails,
  updateBay: adminUpdateBay,
  getMany: adminGetLocations,
  getOne: adminGetLocation,
  update: adminUpdateLocation,
});

const receivingRouter = createTRPCRouter({
  getPendingShipments: adminGetPendingShipments,
  getShipmentForReceiving: adminGetShipmentForReceiving,
  receiveShipmentItem: adminReceiveShipmentItem,
  finalizeReceiving: adminFinalizeReceiving,
  resendPost: adminResendShipmentPost,
  getDraft: adminGetReceivingDraft,
  saveDraft: adminSaveReceivingDraft,
  deleteDraft: adminDeleteReceivingDraft,
  uploadPhoto: adminUploadReceivingPhoto,
});

const labelsRouter = createTRPCRouter({
  getHiddenOwners: adminGetHiddenLabelOwners,
  createCaseLabels: adminCreateCaseLabels,
  getCaseLabels: adminGetCaseLabels,
  reprintCaseLabels: adminReprintCaseLabels,
  printStockLabel: adminPrintStockLabel,
  getLocationLabels: adminGetLocationLabels,
  getBayTotems: adminGetBayTotems,
  markPrinted: adminMarkLabelsPrinted,
});

const operationsRouter = createTRPCRouter({
  getCaseByBarcode: adminGetCaseByBarcode,
  getLocationByBarcode: adminGetLocationByBarcode,
  getStockAtLocation: adminGetStockAtLocation,
  transfer: adminTransferStock,
  repack: adminRepack,
  // Optional photo after a repack is saved
  addRepackPhoto: adminAddRepackPhoto,
  reverseRepack: adminReverseRepack,
});

const stockPricingRouter = createTRPCRouter({
  getByProduct: adminGetProductPricing,
  getBulk: adminGetBulkPricing,
  setImportPrice: adminSetImportPrice,
  setCostOverride: adminSetCostOverride,
  setLineLogistics: adminSetLineLogistics,
  setTransferPrice: adminSetTransferPrice,
  setSellingPrice: adminSetSellingPrice,
  setSellMargin: adminSetSellMargin,
  setOwnerPricing: adminSetOwnerPricing,
  getOwnerPricing: adminGetOwnerPricing,
  // London in-bond market beside In Bond, from the Wine Labs snapshot
  getLondonInBond,
  // One wine asked again now, for a price about to be quoted (spends credits)
  refreshLondonInBond,
  // A client's or supplier's list priced against Wine Labs (spends credits)
  priceSheetLines,
  // The same market split by venue and country: London vs Europe (spends credits)
  inBondByVenue,
  // Raw Wine Labs answer for any filters, to find what a market filter takes (admin, spends credits)
  probeWinelabs,
  // Merchants' in-bond offers across Europe with their country (spends credits)
  inBondListings,
  autoPopulate: adminAutoPopulateImportPrice,
  getProducts: adminGetPricingProducts,
  getBands: adminGetPricingBands,
  setBands: adminSetPricingBands,
  setRelease: adminSetPricingRelease,
  // For sale / held, per in-transit line, without a trip to Logistics
  setInboundAvailability: adminSetInboundAvailability,
  // Hold one owner's wine off the price lists (or back on sale), nobody else's
  setOwnerStockForSale: adminSetOwnerStockForSale,
  setLineMargins: adminSetLineMargins,
  bulkApplyMargin: adminBulkApplyMargin,
  getOwnerSettings: adminGetOwnerPricingSettings,
  // Who changed a price or a rate, when, from what, to what
  getChanges: adminGetPricingChanges,
  setOwnerSettings: adminSetOwnerPricingSettings,
});

const stockRouter = createTRPCRouter({
  getOverview: adminGetStockOverview,
  getByProduct: adminGetStockByProduct,
  getByOwner: adminGetStockByOwner,
  getInbound: adminGetInboundStock,
  getMovements: adminGetMovementHistory,
  // Who each outflow belonged to, and where it went: the statement check
  getOwnerOutflows: adminGetOwnerOutflows,
  // Every repack in a period with its owner: the basis for repack charges
  getRepacks: adminGetRepacks,
  // Warehouse work by owner and kind: the basis for handling charges
  getActivityByOwner: adminGetActivityByOwner,
  // Picks that took bottles, not whole cases: cases opened on the floor
  getSplitCasePicks: adminGetSplitCasePicks,
  getExpiring: adminGetExpiringStock,
  search: adminSearchStock,
  searchRows: adminSearchStockRows,
  lookalikes: adminGetStockLookalikes,
  colours: adminGetWineColours,
  setColour: adminSetWineColour,
  getAll: adminGetAllStockRecords,
  reconcile: adminReconcileStock,
  deleteRecord: adminDeleteStockRecord,
  autoFix: adminAutoFixStock,
  rebuildFromMovements: adminRebuildStockFromMovements,
  import: adminImportStock,
  validateImport: adminValidateImportItems,
  adjustQuantity: adminAdjustStockQuantity,
  // Wine that never came through receiving, dated the day it arrived
  addToStock: adminAddToStock,
  takeOut: adminTakeOutOfStock,
  changeTakeOutReason: adminChangeTakeOutReason,
  recordCorrectionAsTakeOut: adminRecordCorrectionAsTakeOut,
  // Wine back from an order, recorded against the pick it left on
  returnPickToStock: adminReturnPickToStock,
  // A pick booked to the wrong owner's row, moved to the bottles that left
  correctPickSource: adminCorrectPickSource,
  // Reserved and available back in line with the holds that exist
  repairCounters: adminRepairStockCounters,
  // Available above the shelf less holds, brought down; nothing else written
  repairAvailability: adminRepairStockAvailability,
  correctMovementRecord: adminCorrectMovementRecord,
  // Counts, adjustments and hand additions keyed in by mistake, taken out of the ledger
  removeMistakenMovements: adminRemoveMistakenMovements,
  // Fills blanks a repacked row never inherited — producer, re-export BOE
  backfillDetails: adminBackfillStockDetails,
  correctPackConfig: adminCorrectPackConfig,
  findPackMismatches: adminFindPackMismatches,
  syncToZoho: adminSyncStockToZoho,
  updateBoe: adminUpdateStockBoe,
  updateProductName: adminUpdateProductName,
  // Region/country on the product record and wine/spirits category, for the price lists
  setWineDetails: adminSetWineDetails,
  pricing: stockPricingRouter,
});

const ownershipRouter = createTRPCRouter({
  transfer: adminTransferOwnership,
  reserve: adminReserveStock,
  release: adminReleaseReservation,
  // Put a received line on sale, or hold it for its owner
  setForSale: adminSetStockForSale,
  getReservations: adminGetOrderReservations,
  getStockReservations: adminGetStockReservations,
  // On hand, held by order, promised on PCOs, and free — shown at order entry
  getCommitments: adminGetStockCommitments,
  getRequests: adminGetPartnerRequests,
  resolve: adminResolvePartnerRequest,
});

const pickingRouter = createTRPCRouter({
  create: adminCreatePickList,
  delete: adminDeletePickList,
  getMany: adminGetPickLists,
  getOne: adminGetPickList,
  assign: adminAssignPickList,
  pickItem: adminPickItem,
  complete: adminCompletePickList,
  resync: adminResyncPickList,
  reopenShortPick: adminReopenShortPick,
  shipShortRemainder: adminShipShortRemainder,
  resolvePcoOrder: adminResolvePcoOrder,
  feedStatus: adminWarehouseFeedStatus,
  resendPost: adminResendPickListPost,
});

const dispatchRouter = createTRPCRouter({
  create: adminCreateDispatchBatch,
  getMany: adminGetDispatchBatches,
  getOne: adminGetDispatchBatch,
  addOrders: adminAddOrdersToBatch,
  addZohoOrders: adminAddZohoOrdersToBatch,
  removeOrder: adminRemoveOrderFromBatch,
  updateStatus: adminUpdateBatchStatus,
  generateDeliveryNote: adminGenerateDeliveryNote,
  quickDispatch: adminQuickDispatch,
  distributors: adminGetDispatchDistributors,
});

const palletRouter = createTRPCRouter({
  create: adminCreatePallet,
  addCase: adminAddCaseToPallet,
  removeCase: adminRemoveCaseFromPallet,
  seal: adminSealPallet,
  unseal: adminUnsealPallet,
  dissolve: adminDissolvePallet,
  dispatch: adminDispatchPallet,
  move: adminMovePallet,
  getOne: adminGetPallet,
  getMany: adminGetPallets,
  getByBarcode: adminGetPalletByBarcode,
  getLabel: adminGetPalletLabel,
});

const cycleCountRouter = createTRPCRouter({
  create: adminCreateCycleCount,
  getMany: adminGetCycleCounts,
  getOne: adminGetCycleCount,
  start: adminStartCycleCount,
  recordItem: adminRecordCycleCountItem,
  complete: adminCompleteCycleCount,
  reconcile: adminReconcileCycleCount,
});

const healthRouter = createTRPCRouter({
  checkDb: adminHealthCheckDb,
  checkZoho: adminHealthCheckZoho,
});

const adminRouter = createTRPCRouter({
  locations: locationsRouter,
  receiving: receivingRouter,
  labels: labelsRouter,
  operations: operationsRouter,
  stock: stockRouter,
  ownership: ownershipRouter,
  picking: pickingRouter,
  dispatch: dispatchRouter,
  pallets: palletRouter,
  cycleCounts: cycleCountRouter,
  health: healthRouter,
});

const partnerRouter = createTRPCRouter({
  getStock: partnerGetStock,
  // Their own ledger: what arrived, moved bay, was picked or went
  getMovements: partnerGetMovements,
  requestConditionReport: partnerRequestConditionReport,
});

/** Device-authenticated routes for WMS terminals (TC27/Enterprise Browser) */
const deviceLabelsRouter = createTRPCRouter({
  getLocationLabels: deviceGetLocationLabels,
  getBayTotems: deviceGetBayTotems,
});

const deviceRouter = createTRPCRouter({
  labels: deviceLabelsRouter,
});

const wmsRouter = createTRPCRouter({
  admin: adminRouter,
  partner: partnerRouter,
  device: deviceRouter,
});

export default wmsRouter;
