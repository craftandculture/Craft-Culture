# WMS (Warehouse Management System) - Implementation Reference

This document describes the **actual implemented** WMS functionality for Craft & Culture. Use this as the source of truth when working on WMS features.

---

## Quick Reference

### File Structure
```
apps/web/src/app/_wms/
├── controller/          # 51 tRPC procedures (API endpoints)
├── schemas/             # Zod validation schemas
├── utils/               # Helper functions (barcode generators, etc.)
└── router.ts            # tRPC router combining all endpoints

apps/web/src/app/(routes)/(platform)/platform/admin/wms/
├── page.tsx             # Dashboard
├── locations/           # Location management
├── receive/             # Receiving workflow (includes put-away)
├── stock/               # Stock views & reconciliation
├── transfer/            # Transfer workflow
├── repack/              # Repack workflow
├── pick/                # Picking workflow
├── dispatch/            # Dispatch batching
├── labels/              # Label printing
├── movements/           # Movement history
└── ownership/           # Ownership transfer & requests
```

### Database Tables
| Table | Purpose |
|-------|---------|
| `wms_locations` | Warehouse bin locations (A-01-02 format) |
| `wms_stock` | Stock records by product/location/shipment |
| `wms_stock_movements` | Audit trail of all movements |
| `wms_case_labels` | Individual case label records |
| `wms_pick_lists` | Order picking lists |
| `wms_pick_list_items` | Items on pick lists |
| `wms_dispatch_batches` | Batch orders for dispatch |
| `wms_dispatch_batch_orders` | Orders in each batch |
| `wms_delivery_notes` | Delivery notes per batch |
| `wms_repacks` | Repack history (12-pack → 6-pack) |
| `wms_cycle_counts` | Cycle count records |
| `wms_pallets` | Customer storage pallets |
| `wms_pallet_cases` | Cases linked to pallets |
| `wms_storage_charges` | Storage fee tracking |
| `wms_partner_requests` | Partner action requests |
| `wms_receiving_drafts` | Saved receiving progress |

---

## Core Concepts

### Stock Identification
- **LWIN-18**: Unique product identifier including vintage and pack config
  - Format: `{LWIN7}-{vintage}-{bottles}-{sizeMl}`
  - Example: `1010279-2015-06-00750` (Margaux 2015, 6x750ml)
- **Case Barcode**: `CASE-{LWIN18}-{sequence}`
  - Example: `CASE-1010279-2015-06-00750-001`
- **Location Barcode**: `LOC-{locationCode}`
  - Example: `LOC-A-01-02`

### Single Bottles Are Stock Rows, Not a Counter

Stock is modelled in **cases** (`quantity_cases`, `available_cases`, `reserved_cases`). Single-bottle selling breaks that model: cracking a 6-pack to fill a one-bottle order leaves five bottles that are not a case.

Those five are recorded as a **stock row whose pack is 1** — `…-01-…`, `caseConfig` 1 — at the same bay, owner and lot as the case they came from (`utils/moveBottlesToSingles.ts`, called from `adminPickItem` when a case is cracked). This is the shape the warehouse already used for singles arriving from a repack, so every case-based query, view, reservation and pick works on them unchanged.

**Do not reintroduce `open_bottles` as the home for loose stock.** It was a counter on the case row that nothing else read, and the consequences were: the wine vanished from the stock explorer, showed as "Out", could not be matched to an order line, counted as zero in every bottle total, and could not be reserved — while the bottles sat in the bay. The column is retained only so pre-conversion rows still read correctly; a migration in `scripts/migrate.mjs` converts any it finds.

### Matching an Order Line to Stock (pack drift)

The pack a wine is **ordered** in and the pack it **sits on the shelf** in drift apart constantly: a 3-pack is invoiced off a 6-pack, a case is repacked into 3-packs after a pick list was written, or stock arrives under a supplier code. Any lookup answering *"where is this wine"* must therefore ignore the pack segment of the LWIN-18.

**The rule:** match on wine + vintage + bottle size, **any pack** (`1109704-2008-%-00750`). The bottle size stays in the match — a magnum is a different product, not a repack.

| Helper | Use |
|---|---|
| `utils/lwinPackAgnosticPattern.ts` | Builds the `WINE-VVVV-%-SSSSS` LIKE pattern |
| `utils/rankStockByPack.ts` | Orders candidate bays: exact pack → smallest larger pack (break it) → smaller packs (combine) |
| `utils/resolveRepackFromStock.ts` | Pure matcher: does this line need a repack, and from which bay |
| `utils/resolveLineRepack.ts` | DB wrapper around the above for a single line |
| `utils/parseSkuPack.ts` | Reads the pack off a SKU, rejecting corrupt digits (see below) |

**Guards that must not be relaxed:**
- **Vintage must agree.** Picking the wrong year of the right label is worse than reporting no stock. LWIN's non-vintage markers are **both** `0000` and `1000` — `Number('1000')` is truthy, so NV must be detected *before* any numeric comparison.
- **Whole-case picks require the released pack.** Bottles are interchangeable; "1 case" is not — a 3-pack satisfying a case released as a 6-pack ships half the wine.
- **Implausible packs are corrupt data.** `parseSkuPack` rejects anything over 24 bottles: Zoho SKUs have been seen with `66`/`62` in the pack digits, which turned 4 cases into 264 bottles on screen.

**Name matching is the fallback** when the LWIN drifted (order says `1243561-…`, stock holds `W12008024-…`). It compares every significant word, so it is sensitive to text noise — diacritics are stripped (`François` ↔ `Francois`), underscores are word breaks (`Latour_1993`), and pack suffixes are removed (`(3 pack)`, `(6x)`, `(single bottle)`).

### Stock Ownership
Every stock record has an `ownerId` linking to the `partners` table. Stock can be:
- **Consignment**: C&C sells on behalf of partner, takes commission
- **Purchased**: C&C owns the stock outright

### Movement Types
```typescript
'receive'           // Stock received into warehouse
'putaway'           // Stock moved from receiving to bin
'transfer'          // Stock moved between locations
'pick'              // Stock picked for order
'adjust'            // Quantity adjustment
'count'             // Cycle count adjustment
'ownership_transfer' // Ownership changed
'repack_out'        // Source cases consumed in repack
'repack_in'         // Target cases created from repack
```

### Unique Constraints
Stock has a unique index on `(lwin18, location_id, shipment_id)` preventing duplicates.

---

## Implemented Workflows

### 1. Locations (✅ Tested)
**Path**: `/platform/admin/wms/locations`

**Controllers**:
- `adminCreateLocation` - Create single location
- `adminBatchCreateLocations` - Create range (A-01-00 to A-03-03)
- `adminCreateSpecialLocation` - Create RECEIVING/SHIPPING
- `adminGetLocations` - List all locations
- `adminGetLocation` - Get single location details
- `adminUpdateLocation` - Update location
- `adminGetLocationByBarcode` - Lookup by scanned barcode
- `adminGetLocationLabels` - Generate label PDFs

**Status**: Working. Locations can be created, edited, and labels printed.

---

### 2. Receiving (✅ Tested - Feb 2026)
**Path**: `/platform/admin/wms/receive`

**Controllers**:
- `adminGetPendingShipments` - List shipments ready to receive (calculates total cases from items)
- `adminGetShipmentForReceiving` - Get shipment details with items
- `adminReceiveShipmentItem` - Receive one line at a time (the whole-shipment endpoint was removed 20 Dec 2026)
- `adminSaveReceivingDraft` - Save progress mid-receiving
- `adminGetReceivingDraft` - Resume saved receiving
- `adminDeleteReceivingDraft` - Clear draft
- `adminUploadReceivingPhoto` - Upload photo during receiving

**Flow**:
1. Select shipment from pending list (shows correct case totals)
2. Tap on product to enter detail view (auto-scrolls to top)
3. Verify quantity or adjust received quantity
4. Print labels (generates ZPL, auto-focuses scan input)
5. Scan bay barcode for location assignment
6. Confirm and move to next product
7. Complete receiving → creates stock records + movements + case labels

**Key Features**:
- Pack variant handling (expected 12x750ml, received 6x750ml)
- Per-item location assignment via barcode scan
- Idempotency check prevents duplicate stock on retry
- Case labels created automatically during receiving
- Case label download via button → opens with Printer Setup app
- Product cards show: Name, Vintage, Pack Size, Owner
- Total cases calculated from `SUM(logisticsShipmentItems.cases)`
- Auto-scroll to top when entering product detail view
- Auto-focus on scan input when entering printing phase

**Mobile UX Fixes** (Feb 2026):
- Double-scan prevention: 1500ms debounce + 2000ms cooldown after successful scan
- Same-barcode blocking: Prevents scanning identical barcode within 3 seconds
- Keyboard popup prevention: `inputMode="none"` on search bar, removed autoFocus
- Scroll behavior: Uses `requestAnimationFrame` for reliable scroll-to-top
- Focus management: Auto-blur before view transitions

**Status**: Fully tested with 31 products on TC27. All mobile UX issues resolved.

---

### 3. Stock Check / Cycle Count (✅ Tested - Feb 2026)
**Path**: `/platform/admin/wms/stock/check`

**Controllers**:
- `adminGetLocationByBarcode` - Lookup location by scanned barcode
- `adminGetStockAtLocation` - Get stock items at a location
- `adminGetCaseByBarcode` - Lookup case/product by barcode
- `adminGetStockByProduct` - Get all stock for a product across locations
- `adminAdjustStockQuantity` - Adjust quantity during cycle count
- `adminReprintCaseLabels` - Reprint labels for existing stock

**Two Modes**:

#### By Bay (Default)
Scan a bay location barcode to see all stock at that location.

**Flow**:
1. Navigate to Stock → Check button
2. Scan bay QR code (e.g., `LOC-A-01-01`)
3. See list of stock items at that location
4. Each item shows: name, vintage, pack size, LWIN, owner, case count
5. Tap "Edit Qty" to adjust quantity (cycle count)
6. Tap printer icon to reprint labels for that stock

**Edit Quantity Flow**:
1. Tap "Edit Qty" on stock item
2. Use +/- buttons to adjust
3. See change indicator (e.g., "+2 from 5")
4. Enter optional reason
5. Tap "Save" → creates adjustment movement

**Reprint Labels**:
1. Tap printer icon next to stock item
2. ZPL file downloads with existing case labels
3. Print on Zebra printer
4. Labels match original (same barcodes)

#### By Product
Scan a case barcode to see total stock across all locations.

**Flow**:
1. Tap "By Product" tab
2. Scan case label barcode
3. See product header with name, LWIN, pack size
4. See "TOTAL STOCK" card with total cases
5. See breakdown by location
6. Tap "Done - Check Another Product" to reset

**Edge Cases Handled**:
- Empty bay: Shows "No Stock - This location is empty"
- Invalid barcode: Shows "Location not found: XXX"
- Product not found: Shows "Product Not Found" message

**Status**: Fully tested on desktop and mobile.

---

### 4. Stock Views (✅ Tested)
**Path**: `/platform/admin/wms/stock`

**Controllers**:
- `adminGetStockOverview` - Dashboard totals
- `adminGetStockByProduct` - Stock grouped by LWIN18
- `adminGetStockByOwner` - Stock grouped by partner
- `adminGetAllStockRecords` - All stock records (raw list)
- `adminSearchStock` - Search by product name/LWIN
- `adminGetStockAtLocation` - Stock at specific location
- `adminGetExpiringStock` - Stock with expiry dates
- `adminSyncStockToZoho` - Sync WMS quantities to Zoho Inventory

**Stock Page Features**:
- "Check" button → Opens Stock Check page
- "Sync Zoho" button → Syncs stock to Zoho Inventory

**Status**: Working. Stock totals verified.

---

### 5. Reconciliation (✅ Tested)
**Path**: `/platform/admin/wms/stock/reconcile`

**Controllers**:
- `adminReconcileStock` - Compare movements vs stock
- `adminAutoFixStock` - Auto-fix discrepancies
- `adminDeleteStockRecord` - Manual deletion with audit
- `adminDeduplicateStock` - Merge duplicates

**Flow**:
1. View reconciliation page
2. See expected vs actual stock
3. Click "Auto-Fix" to resolve issues
4. Or manually delete specific records

**Status**: Working. Auto-fix handles orphans and duplicates.

---

### 6. Transfer (⚠️ Needs Testing)
**Path**: `/platform/admin/wms/transfer`

**Controllers**:
- `adminTransferStock` - Move stock between locations

**Flow**:
1. Scan source (case or location)
2. Select quantity if partial
3. Scan destination
4. Confirm transfer

**Unknowns**:
- [ ] Can partial transfers be done?
- [ ] Does it work for all movement types?

---

### 7. Repack (✅ Tested)
**Path**: `/platform/admin/wms/repack`

**Controllers**:
- `adminRepack` - Split case configs (12-pack → 6-packs)

**Flow** (7-step wizard matching physical workflow):
1. **Scan Source Bay** - Go to bay and scan its barcode
2. **Select Case** - Choose which stock to repack
3. **Select Target Size** - Pick new case configuration (e.g., 6-pack → 2-pack)
4. **Remove Case** - Confirm you've taken the case from the shelf
5. **Physical Repack** - Open case and repack bottles (with instructions)
6. **Scan Destination Bay** - Scan where to put repacked cases (can be different location)
7. **Success** - Download labels for new cases

**Key Features**:
- Supports different source and destination locations
- Case labels generated automatically for repacked cases
- Source stock record kept at 0 quantity (not deleted) to preserve FK references
- Movements: `repack_out` for source, `repack_in` for target
- Reconciliation correctly accounts for repack movements

**Status**: Working. 7-step wizard tested with label download.

---

### 7b. Correcting a Mis-Recorded Pack ("Fix pack")
**Path**: Stock Explorer → expand a product → **Fix pack** (beside Adjust)

**Controller**: `adminCorrectPackConfig` (`wms.admin.stock.correctPackConfig`)

**This is not a repack, and the difference matters.** A repack conserves BOTTLES,
because bottles physically move between cases: 18×6 becomes 36×3, still 108
bottles. Use it when the warehouse actually opened cases.

Fix pack is for when nothing was touched and the pack size was simply recorded
wrongly — 18 cases logged as 6-packs that were always 3-packs. There the CASE
count is the counted truth and must be preserved, so the bottle count moves with
the corrected pack: 108 → 54.

| | Cases | Bottles |
|---|---|---|
| Repack 6 → 3 | 18 → 36 | 108 → 108 |
| Fix pack 6 → 3 | 18 → 18 | 108 → **54** |

**What it does beyond the number:**
- **Re-keys the SKU.** The pack is encoded in the LWIN-18, so correcting it
  rewrites `…-06-…` to `…-03-…`, merging into an existing line if one already
  sits at that location for the same owner and lot.
- **Reissues case labels.** Their barcodes embed the LWIN-18, so the old ones no
  longer describe what is on the shelf. Old labels are deactivated and new ones
  minted — **the physical labels need reprinting**.
- **Records the change.** An `adjust` movement with `reason_code`
  `pack_correction`, noting the bottle change, so the drop is not a mystery in a
  later reconciliation.

**Known consequence:** stored pricing is keyed to the old LWIN-18, so the
corrected SKU shows no import price until it is set again in Pricing Manager —
and until then the line drops out of the consumer catalogue feeds as unpriced.

---

### 7c. Stock checker (nightly, Dec 2026)
**Where**: the **Stock checks** card above the Stock Explorer tiles → **Review**
(one finding at a time) and **Fixed overnight** (with Undo). Code in
`_stockCheck/`; cron `/api/cron/stock-check` at 22:00 UTC (02:00 Dubai).

Deterministic checks, not an LLM. `planStockChecks` is pure and unit-tested;
`loadStockCheckInputs` reads the data once per run and reuses the same rules
as the screens (`describePackMismatch`, `findStockCounterDrift`,
`planLedgerReconcile`, `pricingRowFlags` × `onPriceListConditions`,
`getCollectorStockHolds`, `planSkuCleanup`), so counts agree with them.

**Fixes on its own** (each logged in `stock_check_fixes` with before/after;
Undo restores the old value only if nobody has changed it since):
- Dashes a raw 18-digit LWIN (unless a dashed twin already sits in the bay)
- Fills a blank producer from `lwin_wines`, and a blank region/country on the
  product record
- Copies the shipment's re-export BOE onto a blank line; a repacked line takes
  the BOE (and lot) of the line it came from first
- Merges exact duplicate rows (`mergeDuplicateStockRows`; a merge cannot be
  undone automatically — its log line lists the lines joined)
- Puts reserved/available back in line with active holds where the holds fit
  on the shelf (`repairStockCounters`)

**Never touched automatically**: LWIN re-keys, pack, owner, quantity, for-sale,
price. Those go to review, with the existing staff action on the card (Fix
pack, Update BOE, Set wine details, Hold for the owner, or a link to the
Pricing Manager / shipment / Zoho Codes).

**Shadow mode** is on unless `STOCK_CHECK_SHADOW=off`: fixes are recorded as
"would fix" and nothing is written. **Cap**: more than 200 safe fixes in one
run and none are applied (recorded as would-fix, flagged in Slack).

**Findings** live in `stock_check_findings`, one per check + record. Dismiss
needs a reason and holds until the row's fingerprint changes; a finding no
longer detected is resolved. Open findings feed Team Tasks through
`runOpsChecks` (one job per check: warehouse + Laraine for pack/BOE/repack,
Kevin for identity/owner, Sophie for price). Slack summary to
`SLACK_AGENT_STOCK_WEBHOOK_URL` (skipped with a log line when unset); a report
for the Home "From your agents" card as `stock-checker`.

**Repack photo**: optional "Add photo" card at the end of the repack screen
(`wms.admin.operations.addRepackPhoto` → `wms_repacks.photos`). Nothing else in
the repack flow changed. Repacks with no photo are one count, for information.

After a deploy, confirm the migration ran: `stock_check_findings`,
`stock_check_fixes` and `wms_repacks.photos` must exist. Until they do, the
card stays hidden and the cron does nothing.

---

### 8. Picking (✅ Tested)
**Path**: `/platform/admin/wms/pick` (desktop) and `/platform/admin/wms/pick/[pickListId]` (mobile picking)

**Controllers**:
- `adminCreatePickList` - Create pick list from order
- `adminGetPickLists` - List all pick lists
- `adminGetPickList` - Get single pick list
- `adminAssignPickList` - Assign to picker
- `adminPickItem` - Mark item as picked (decrements stock)
- `adminCompletePickList` - Complete picking

**Flow**:
1. Create pick list from order (desktop)
2. Open pick list on TC27
3. For each item:
   - Scan location barcode (verifies correct location)
   - Scan case barcode (verifies correct product)
   - Confirm quantity picked
4. Complete when all items picked
5. Download case labels for picked items

**Key Features**:
- Case label download on pick completion
- Scanner integration for location and case verification
- Suggested bay resolved at release (`adminReleaseToPick`) and previewed on the New Pick List screen before release, both through `rankStockByPack` so the bay shown is the bay the operator is sent to
- Split-case picking: a bottle pick draws from open bottles first, then cracks a sealed case
- `adminPickItem` matches stock **at the bay** pack-agnostically — the LWIN on the line is a snapshot from release and goes stale the moment someone repacks that bay

**Printable sheet**: `GET /api/admin/wms/picking-list/[pickListId]` renders `PickingListPDFTemplate`. The registered Roboto subset has **no arrow or box glyphs** — `→ ↻ □` render as stray punctuation, so keep the sheet to plain ASCII.

**Known gaps**:
- [x] `reserveStockForOrderItems` matched the exact LWIN only — replaced (2026-10) by `holdStockForSalesOrder`, pack-agnostic and in bottles, used by the sync job, the Sync button, line reconcile and release-to-pick
- [ ] `adminQuickDispatch` has the same exact-LWIN lookup, and silently dispatches without decrementing when it misses
- [ ] The NUC local server carries its own copy of the pick endpoints; fixes here do not reach it

---

### 9. Dispatch Batching (✅ Tested)
**Path**: `/platform/admin/wms/dispatch`

**Controllers**:
- `adminCreateDispatchBatch` - Create batch for distributor
- `adminGetDispatchBatches` - List batches
- `adminGetDispatchBatch` - Get batch details
- `adminAddOrdersToBatch` - Add orders to batch (PCO or Zoho orders)
- `adminUpdateBatchStatus` - Update status (draft → picking → staged → dispatched → delivered)
- `adminGenerateDeliveryNote` - Generate delivery note PDF

**Flow**:
1. Create batch, select distributor
2. Add orders to batch (confirmed PCO or picked Zoho orders)
3. Start picking → status = 'picking'
4. Mark staged → status = 'staged'
5. Generate delivery note PDF
6. Download case labels for dispatch
7. Dispatch → status = 'dispatched'
8. Mark delivered → status = 'delivered'

**Key Features**:
- Case label download on dispatch
- Delivery note PDF generation

**Status**: UI complete with label printing

---

### 10. Ownership (⚠️ Not Tested)
**Path**: `/platform/admin/wms/ownership`

**Controllers**:
- `adminTransferOwnership` - Transfer stock to new owner
- `adminReserveStock` - Reserve stock for order
- `adminReleaseReservation` - Release reserved stock
- `adminGetPartnerRequests` - List partner requests
- `adminResolvePartnerRequest` - Approve/reject request

**Unknowns**:
- [ ] Does ownership transfer update all related records?
- [ ] How does reservation affect available quantity?

---

### 11. Labels (✅ Tested)
**Path**: `/platform/admin/wms/labels` (desktop) and `/wms/labels` (mobile/TC27)

**Controllers**:
- `adminCreateCaseLabels` - Generate case label records with ZPL
- `adminGetCaseLabels` - Get labels for shipment
- `adminGetLocationLabels` - Generate location labels (4"x2")
- `adminMarkLabelsPrinted` - Track print status

**Utils**:
- `generateLabelZpl` - Generate ZPL for case labels (4"x2", Code 128)
- `generateLocationLabelZpl` - Generate ZPL for location labels (4"x2", QR code)
- `generateBayTotemZpl` - Generate ZPL for bay totems (4"x6", multiple QR codes)
- `generateCaseLabelBarcode` - Generate case barcode string
- `downloadZplFile` - Trigger browser download of ZPL file
- `generateBatchLabelsZpl` - Combine multiple labels into single ZPL

**Case Label Layout** (4"x2" at 203 DPI):
```
┌────────────────────────────────────────────┐
│  Craft & Culture                           │
│  ║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║║  │
│  CASE-1098427-2018-02-01500-001            │
│  ─────────────────────────────────────────  │
│  Chateau FONTENIL 2018 AOP FRONSAC         │
│  ORIGINE FRANCE (2x)                       │
│  2x1500ml                                  │
│  Vintage: 2018           Owner: Exception  │
│  LWIN: 1098427-2018-02-01500  Lot: 2026... │
└────────────────────────────────────────────┘
```

**Printing Workflow** (TC27 → ZD421):
1. Complete a WMS operation (Receive, Pick, Dispatch, Repack)
2. Click "Download X Labels" button
3. Browser downloads `.zpl` file
4. Open file with "Printer Setup Utility" app on TC27
5. Printer receives ZPL and prints

**Label Printing in Each Flow**:
- **Receiving**: Download labels after completing receive
- **Pick**: Download labels when pick list completed
- **Dispatch**: Download labels when batch dispatched
- **Repack**: Download labels for new cases after repack

**Note**: Direct Bluetooth printing not working because ZD421 is BLE-only. Enterprise Browser's EB.PrinterZebra requires Bluetooth Classic. **WiFi module on order** for TCP/IP printing (planned for next week).

**Status**: Working. All label types print correctly via download workflow.

---

### 12. Movement History (✅ Tested)
**Path**: `/platform/admin/wms/movements`

**Controllers**:
- `adminGetMovementHistory` - Get all movements with filters

**Status**: Working. Shows all movements with details.

---

## API Patterns

### Calling WMS APIs
```typescript
// Browser (React Query)
const api = useTRPC();
const { data } = useQuery(api.wms.admin.stock.getOverview.queryOptions());

// Mutation
const mutation = useMutation(api.wms.admin.stock.deleteRecord.mutationOptions());
mutation.mutate({ stockId: '...', reason: '...' });
```

### Router Structure
```typescript
wms.admin.locations.*     // Location management
wms.admin.receiving.*     // Receiving workflow
wms.admin.labels.*        // Label printing
wms.admin.operations.*    // Put-away, transfer, repack
wms.admin.stock.*         // Stock queries & reconciliation
wms.admin.ownership.*     // Ownership transfer
wms.admin.picking.*       // Order picking
wms.admin.dispatch.*      // Dispatch batching
wms.partner.*             // Partner portal APIs
```

---

## Common Operations

### Create Stock from Shipment
```typescript
// adminReceiveShipment does:
1. Validate shipment exists with partner
2. Generate lot number
3. For each item:
   - Generate LWIN18 from product details
   - Check for existing stock (idempotency)
   - Create wms_stock record
   - Create wms_case_labels records
   - Create wms_stock_movements record (type: 'receive')
4. Update shipment status to 'delivered'
```

### Delete Stock with Audit
```typescript
// adminDeleteStockRecord does:
1. Get stock record
2. Create adjustment movement (negative quantity)
3. Delete stock record
```

### Auto-Fix Reconciliation
```typescript
// adminAutoFixStock does:
1. Find orphan stock (no receive movement)
2. Delete orphans with audit trail
3. Find duplicate groups
4. Merge duplicates (keep oldest, delete rest)
5. Return final reconciliation state
```

---

## Mobile UX Components

### ScanInput Component
**Path**: `_wms/components/ScanInput.tsx`

A mobile-optimized input designed for Zebra TC27 barcode scanners. The scanner acts as a keyboard wedge, sending characters followed by Enter.

**Props**:
```typescript
interface ScanInputProps {
  onScan: (barcode: string) => void;  // Called when Enter pressed with value
  placeholder?: string;               // Default: "Scan barcode..."
  isLoading?: boolean;                // Shows spinner, disables input
  autoFocus?: boolean;                // Auto-focus on mount (default: true)
  error?: string;                     // Error message to display
  success?: string;                   // Success message to display
  label?: string;                     // Label above input
  disabled?: boolean;                 // Disable input
  showKeyboard?: boolean;             // Show virtual keyboard (default: false)
}
```

**Imperative Handle**:
```typescript
interface ScanInputHandle {
  focus: () => void;  // Programmatically focus the input
}

// Usage:
const scanInputRef = useRef<ScanInputHandle>(null);
scanInputRef.current?.focus();
```

**Anti-Double-Scan Features**:
- **Debounce**: 1500ms between scans (prevents rapid-fire duplicate scans)
- **Same-value blocking**: Ignores identical barcode within 3 seconds
- **Cooldown**: 2000ms cooldown after successful scan (ignores all input during processing)
- **Processing lock**: `processingRef` prevents concurrent scan handling
- **Safety timeout**: 5-second auto-reset if processingRef gets stuck
- **Error recovery**: processingRef resets when error prop changes

**Keyboard Popup Prevention**:
- `inputMode="none"` prevents virtual keyboard on focus
- Scanner sends keystrokes directly as keyboard wedge
- Set `showKeyboard={true}` for manual entry fallback

### Mobile UX Patterns

**Auto-Scroll to Top**:
```typescript
// Use requestAnimationFrame to ensure DOM is ready
requestAnimationFrame(() => {
  window.scrollTo({ top: 0, behavior: 'instant' });
});
```

**Focus Management**:
```typescript
// Blur before view transitions to prevent keyboard popup
if (document.activeElement instanceof HTMLElement) {
  document.activeElement.blur();
}
```

**Auto-Focus on Phase Change**:
```typescript
// Focus scan input when entering specific workflow phase
useEffect(() => {
  if (productPhase === 'printing' && scanInputRef.current) {
    setTimeout(() => {
      scanInputRef.current?.focus();
    }, 100);
  }
}, [productPhase]);
```

---

## Hardware Integration

### Zebra TC27 Mobile Computer
- Android-based mobile computer with built-in scanner
- Runs Enterprise Browser (Chrome-based)
- Keyboard wedge mode (scanned barcodes type as keyboard input)
- Access web app at: `warehouse.craftculture.xyz`

### Zebra ZD421 Printer
- 4" x 2" (100mm x 50mm) direct thermal labels - for case labels, location labels
- 4" x 6" (100mm x 150mm) direct thermal labels - for bay totems
- **Connection**: BLE only (Bluetooth Low Energy)
- **Current printing method**: Download ZPL file → Open with "Printer Setup Utility" app
- **Future**: TCP/IP printing when WiFi module arrives

### Label Types
| Label | Size | Format | Use |
|-------|------|--------|-----|
| Case Label | 4"x2" | Code 128 barcode | Individual wine cases |
| Location Label | 4"x2" | QR code + text | Rack/bin locations |
| Bay Totem | 4"x6" | 4 QR codes | Multi-level bay signage |

### Barcode Formats
| Type | Format | Example |
|------|--------|---------|
| Case | `CASE-{LWIN18}-{seq}` | `CASE-1010279-2015-06-00750-001` |
| Location | `LOC-{code}` | `LOC-A-01-02` |
| Batch | `BATCH-{year}-{seq}` | `BATCH-2026-0042` |

### ZPL Components
Located in `_wms/utils/`:
- `generateLabelZpl.ts` - Case label ZPL (Code 128, 4"x2")
- `generateLocationLabelZpl.ts` - Location label ZPL (QR, 4"x2")
- `generateBayTotemZpl.ts` - Bay totem ZPL (multi-QR, 4"x6")

### ZebraPrint Component
Located in `_wms/components/ZebraPrint.tsx`:
- Supports Enterprise Browser (EB.PrinterZebra)
- Supports Web Bluetooth (BLE)
- Supports Desktop Browser Print SDK
- **Note**: EB.PrinterZebra requires Bluetooth Classic - doesn't work with BLE-only printer

---

## Testing Checklist

### UAT Test Checklists
Interactive HTML test checklist available at:
- **URL**: `https://warehouse.craftculture.xyz/wms-test-checklists.html`
- **Source**: `apps/web/public/wms-test-checklists.html`
- **Also**: Markdown version at `apps/web/docs/WMS-TEST-CHECKLISTS.md`

**Features**:
- Interactive checkboxes for all test steps
- Progress bar with localStorage persistence
- Covers 6 flows: Receiving, Stock Check, Picking, Transfer, Zoho Sync, Mobile UX
- Sign-off section for testers

### Before Go-Live
- [ ] Create all warehouse locations
- [ ] Test receiving a shipment end-to-end
- [ ] Test barcode scanning on TC27
- [ ] Test label printing on ZD421
- [ ] Verify stock totals match movements
- [ ] Test stock check workflow (by bay and by product)
- [ ] Test transfer workflow
- [ ] Test reconciliation auto-fix

### Integration Points
- [x] Logistics shipments flow to receiving
- [x] Orders create pick lists (manual trigger via "Release to Pick")
- [x] Pick completion updates stock
- [ ] Dispatch updates order status

---

## Pick List Integration

### How Pick Lists Are Created

Pick lists are **manually triggered** by admin users - there is no automatic creation. Two order sources can create pick lists:

#### 1. Private Client Orders (PCO)
**Path**: Private Client Orders → Order Detail → Create Pick List

**Flow**:
1. Customer places order via B2C checkout
2. Payment confirmed → order status = `client_paid`
3. Admin navigates to order detail page
4. Clicks "Create Pick List" button
5. Pick list created with status = `pending`
6. Picker opens pick list on TC27 and picks items

**Order Statuses**:
- `pending_payment` → `client_paid` → `picked` → `dispatched` → `delivered`

#### 2. Zoho Sales Orders
**Path**: Zoho Sales Orders → Order Detail → Create Pick List

**Flow**:
1. Sales team creates order in Zoho CRM
2. Zoho webhook syncs order to platform
3. Admin views order in Zoho Orders section
4. Clicks "Create Pick List" button
5. Pick list created with status = `pending`
6. Picker opens pick list on TC27 and picks items

**Order Statuses**:
- `confirmed` → `picked` → `dispatched` → `delivered`

### Pick List States

```
pending → assigned → in_progress → completed
```

| State | Description |
|-------|-------------|
| `pending` | Just created, not assigned |
| `assigned` | Assigned to picker, not started |
| `in_progress` | Picker actively working |
| `completed` | All items picked |

### Why Manual Trigger?

1. **Inventory verification**: Admin can verify stock before committing to pick
2. **Batch planning**: Multiple orders can be grouped for efficient picking
3. **Priority control**: Urgent orders can be prioritized
4. **Error prevention**: Avoids creating pick lists for orders with issues

---

## Known Issues & Workarounds

### Issue: Duplicate Stock on Retry
**Fixed**: Receiving now checks for existing stock before creating. Database has unique constraint.

### Issue: Reconciliation Double-Counting
**Fixed**: Stock corrections (reason_code = 'stock_correction') excluded from expected calculation.

### Issue: Transfer Handling in Rebuild
**Fixed**: The `rebuildFromMovements` controller now correctly handles transfers by treating each transfer as two separate effects: subtract from source location, add to destination location.

### Issue: Labels Not Printing
**Workaround**: Ensure Zebra Browser Print app is running on TC27, printer is paired via Bluetooth.

---

## Security Notes

### Authentication
- All admin controllers use `adminProcedure` which enforces admin role authentication
- Partner controllers use `partnerProcedure` which filters by partner ID

### SQL Injection Prevention
- All SQL queries use Drizzle ORM's parameterized `sql` template literals
- No raw string concatenation in SQL queries

### Audit Trail
- All stock modifications create movement records
- Auto-fix and rebuild operations are logged with `reasonCode: 'stock_correction'`
- Delete operations require a reason which is stored in movement notes

### Data Validation
- Input validation via Zod schemas on all mutations
- Database constraints prevent duplicate stock records

---

## Next Steps & Testing Plan

### Immediate Testing Required

#### 1. Pick Flow (Priority: HIGH)
Full end-to-end testing needed:
- [ ] Create pick list from order
- [ ] Open pick list on TC27
- [ ] Scan location barcode verification
- [ ] Scan case barcode verification
- [ ] Confirm quantity picked
- [ ] Complete pick list
- [ ] Download and print case labels
- [ ] Verify stock decremented correctly

#### 2. Repack Flow (Priority: MEDIUM)
New 7-step wizard needs final testing:
- [x] Scan source bay
- [x] Select stock to repack
- [x] Select target case config
- [x] Confirm removal from bay
- [x] Physical repack instructions screen
- [x] Scan destination bay
- [ ] Verify labels print correctly with updated spacing
- [ ] Verify stock moved to correct destination location
- [ ] Verify reconciliation shows no errors

#### 3. Dispatch Flow (Priority: MEDIUM)
- [ ] Create dispatch batch
- [ ] Add orders to batch
- [ ] Complete picking for batch
- [ ] Download case labels
- [ ] Generate delivery note PDF
- [ ] Mark as dispatched
- [ ] Mark as delivered

#### 4. Receiving Flow (✅ COMPLETED - Feb 2026)
- [x] Select shipment (total cases now calculated correctly)
- [x] Enter quantities
- [x] Download labels
- [x] Verify labels print with correct Owner field
- [x] Mobile UX: No keyboard popup on product selection
- [x] Mobile UX: Auto-scroll to top on product detail view
- [x] Mobile UX: Auto-focus scan input when printing phase
- [x] Mobile UX: No double-scan issues (tested with 31 products)

### WiFi Module Integration (Next Week)

When WiFi module arrives for ZD421 printer:

1. **Hardware Setup**:
   - Install WiFi module in ZD421
   - Connect printer to warehouse WiFi network
   - Note printer's IP address

2. **Code Changes**:
   - Add TCP/IP printing support to `ZebraPrint` component
   - Add printer IP configuration to settings
   - Update label generation to send directly via TCP

3. **New Print Flow**:
   ```
   Current:  Click "Download" → Open file → Printer Setup app → Print
   Future:   Click "Print" → Direct TCP/IP to printer → Print
   ```

4. **Benefits**:
   - One-click printing (no download step)
   - Faster workflow
   - No dependency on Printer Setup app

### UX/UI Improvements to Consider

1. **Repack Flow**:
   - Add visual timer during physical repack step (optional)
   - Add "Same as source" quick button for destination bay

2. **Pick Flow**:
   - Add batch picking mode (multiple orders at once)
   - Add pick path optimization

3. **Labels**:
   - Consider adding C&C logo (when WiFi direct printing works)
   - Add batch print option (print all at once)

4. **General**:
   - Add sound/vibration feedback on TC27 for successful scans
   - Add offline mode support for warehouse areas with weak WiFi

### Known Issues to Monitor

1. **Repack Number Duplicates** - Fixed (was ordering ASC instead of DESC)
2. **FK Constraint on Repack** - Fixed (now keeps source stock at 0, not deleted)
3. **Reconciliation Orphans** - Fixed (now includes repack_in as valid source)
4. **Label Spacing** - Improved (may need fine-tuning based on feedback)

---

## UX/UI Review & Proposed Improvements

### Current Strengths

**Dashboard:**
- Mobile-first design with large touch targets (44px+ for quick actions)
- Clear KPI summary at top with 4 key metrics
- Critical alerts (reconciliation, expiry) prominently displayed
- Quick actions grid is intuitive and scannable

**Stock Check:**
- Two-mode approach (By Bay / By Product) covers both use cases
- Tab switching is clear and maintains state
- Edit quantity flow with +/- buttons is intuitive
- Reprint labels accessible with printer icon

**Receiving:**
- Phase-based workflow (Verify → Print → Shelve) is clear
- Draft saving for interrupted sessions
- Photo capture for documentation
- Auto-scroll to top on product selection

**Picking:**
- Two-step verification (location → case) ensures accuracy
- "GO TO BAY" instruction is prominent
- Duplicate scan prevention works well

**Mobile UX:**
- ScanInput handles keyboard-wedge scanners correctly
- `inputMode="none"` prevents virtual keyboard popup
- Anti-double-scan with debounce + cooldown
- Safety timeout prevents stuck state

### Proposed Improvements

**High Priority:**

1. **Add Stock Check to Dashboard Quick Actions**
   - Stock Check is frequently used but requires Stock → Check navigation
   - Add as 5th quick action tile or replace Repack

2. **Add Sound/Vibration Feedback on Scan**
   - Currently scans have no haptic feedback
   - Add `navigator.vibrate(100)` on successful scan
   - Consider success/error sounds using Web Audio API

3. **Add Progress Indicator to Receiving**
   - Show "3 of 12 products completed" in header
   - Visual progress bar for long shipments

4. **Improve Empty State for Stock Check By Bay**
   - Current "No Stock - This location is empty" is minimal
   - Add "Last movement at this location: [date]" if available
   - Add "Transfer stock here" action button

**Medium Priority:**

5. **Add Batch Scanning Mode for Receiving**
   - Currently scan one bay → print → repeat
   - Allow scanning multiple bays then batch print

6. **Add Pick Path Optimization**
   - Sort pick items by physical location
   - Show "Next nearest bay" after each pick

7. **Add Offline Mode Support**
   - Cache critical data in IndexedDB
   - Queue mutations for sync when online
   - Important for warehouse areas with weak WiFi

8. **Add Quick Location Switch in Stock Check**
   - After checking Bay A-01-02, allow quick jump to A-01-03
   - Numeric pad for level/position entry

**Low Priority (Nice to Have):**

9. **Add Dark Mode Toggle on Dashboard**
   - Quick toggle for warehouse lighting conditions
   - Currently follows system preference only

10. **Add Keyboard Shortcuts for Desktop**
    - `Ctrl+R` for Receive, `Ctrl+P` for Pick, etc.
    - Power users on desktop benefit from shortcuts

11. **Add Dashboard Widgets Customization**
    - Let users reorder/hide quick action tiles
    - Remember preference in localStorage

---

## Future Work (Not Implemented)

- Customer storage pallets (schema exists, UI not built)
- Storage fee billing (schema exists, UI not built)
- Cycle counting (schema exists, UI not built)
- Partner portal stock view (controller exists, UI partial)
- Zoho integration for invoices/settlements
- Direct TCP/IP printing (waiting for WiFi module)

---

## Changelog

### February 2026 (Week 2)

**Stock Check Feature** (NEW):
- Added Stock Check page at `/platform/admin/wms/stock/check`
- Two modes: "By Bay" (scan location) and "By Product" (scan case)
- Edit quantity with +/- buttons for cycle counting
- Creates adjustment movements with optional reason
- Added `adminAdjustStockQuantity` controller

**Reprint Labels Feature** (NEW):
- Added printer icon to Stock Check By Bay results
- Reprint existing case labels for any stock item
- Added `adminReprintCaseLabels` controller
- Downloads ZPL with all labels for that product/location

**Zoho Inventory Sync** (NEW):
- Added "Sync Zoho" button to Stock page
- Syncs WMS quantities to Zoho Inventory
- Added `adminSyncStockToZoho` controller
- Creates inventory adjustments in Zoho

**ScanInput Reliability Improvements**:
- Fixed processingRef getting stuck after errors
- Added effect to reset processingRef when error prop changes
- Added 5-second safety timeout (auto-resets if stuck)
- Fixes issue where scan input clears but nothing happens

**UAT Test Checklists** (NEW):
- Created interactive HTML test checklist at `/wms-test-checklists.html`
- Covers all WMS flows: Receiving, Stock Check, Picking, Transfer, Zoho Sync
- Progress tracking with localStorage persistence
- Sign-off section for testers

**Files Added**:
- `_wms/controller/adminAdjustStockQuantity.ts` - Cycle count adjustments
- `_wms/controller/adminReprintCaseLabels.ts` - Reprint existing labels
- `_wms/controller/adminSyncStockToZoho.ts` - Zoho inventory sync
- `public/wms-test-checklists.html` - UAT test checklist
- `docs/WMS-TEST-CHECKLISTS.md` - Markdown version

**Files Modified**:
- `_wms/components/ScanInput.tsx` - Safety timeout, error recovery
- `_wms/router.ts` - Added new controllers
- `(routes)/.../wms/stock/check/page.tsx` - Stock Check UI

---

### February 2026 (Week 1)

**Receiving Flow UX Improvements**:
- Fixed total cases showing 0 on pending shipments list (now uses `SUM(logisticsShipmentItems.cases)`)
- Fixed double-scan issues with 1500ms debounce + 2000ms cooldown
- Fixed keyboard popup when selecting products (removed autoFocus, added `inputMode="none"`)
- Fixed page not scrolling to top (using `requestAnimationFrame`)
- Added auto-focus on scan input when entering printing phase
- Added `forwardRef` and `useImperativeHandle` to ScanInput component
- Tested end-to-end with 31 products on TC27

**Files Modified**:
- `_wms/components/ScanInput.tsx` - Anti-double-scan, imperative handle
- `_wms/controller/adminGetPendingShipments.ts` - Total cases calculation
- `(routes)/.../wms/receive/[shipmentId]/page.tsx` - Mobile UX fixes
