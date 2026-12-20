'use client';

import {
  IconAlertTriangle,
  IconArrowLeft,
  IconArrowRight,
  IconCalculator,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconDots,
  IconDownload,
  IconFileText,
  IconGripVertical,
  IconLoader2,
  IconLock,
  IconPackage,
  IconPencil,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUpload,
  IconWand,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import Link from 'next/link';
import { useParams, usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import ShipmentInstructions from '@/app/_buying/components/ShipmentInstructions';
import ShipmentUkWinePanel from '@/app/_cellar/components/admin/ShipmentUkWinePanel';
import ActivityLog from '@/app/_logistics/components/ActivityLog';
import LogisticsDocumentUpload from '@/app/_logistics/components/DocumentUpload';
import LogUpdateSheet from '@/app/_logistics/components/LogUpdateSheet';
import EditableField from '@/app/_logistics/components/shipment/EditableField';
import HeldChip from '@/app/_logistics/components/shipment/HeldChip';
import InlineConfirm from '@/app/_logistics/components/shipment/InlineConfirm';
import OwnerChip from '@/app/_logistics/components/shipment/OwnerChip';
import ShipmentOwners from '@/app/_logistics/components/shipment/ShipmentOwners';
import SplitPackDialog from '@/app/_logistics/components/shipment/SplitPackDialog';
import ShipmentReconciliation from '@/app/_logistics/components/ShipmentReconciliation';
import ShipmentStatusBadge from '@/app/_logistics/components/ShipmentStatusBadge';
import ShipmentStatusStepper from '@/app/_logistics/components/ShipmentStatusStepper';
import ShipmentTracker from '@/app/_logistics/components/ShipmentTracker';
import ShipmentTypeBadge from '@/app/_logistics/components/ShipmentTypeBadge';
import SignaturePad from '@/app/_logistics/components/SignaturePad';
import buildShipmentItemsCsv from '@/app/_logistics/utils/buildShipmentItemsCsv';
import displayCase from '@/app/_logistics/utils/displayCase';
import findBilledBottleGaps from '@/app/_logistics/utils/findBilledBottleGaps';
import groupSameWineOrder from '@/app/_logistics/utils/groupSameWineOrder';
import isValidHsCode from '@/app/_logistics/utils/isValidHsCode';
import needsDepartureDate from '@/app/_logistics/utils/needsDepartureDate';
import { buildOwnerTones, cleanOwnerName, ownerKeyOf } from '@/app/_logistics/utils/ownerTones';
import { SHIPMENT_STATUSES } from '@/app/_logistics/utils/shipmentStatuses';
import wineGroupKey from '@/app/_logistics/utils/wineGroupKey';
import {
  readZohoSync,
  zohoLineState,
  zohoSyncedCount,
} from '@/app/_logistics/utils/zohoSyncLog';
import type { LwinLookupResult } from '@/app/_lwin/components/LwinLookup';
import LwinLookup from '@/app/_lwin/components/LwinLookup';
import Badge from '@/app/_ui/components/Badge/Badge';
import Button from '@/app/_ui/components/Button/Button';
import ButtonContent from '@/app/_ui/components/Button/ButtonContent';
import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogDescription from '@/app/_ui/components/Dialog/DialogDescription';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';
import Icon from '@/app/_ui/components/Icon/Icon';
import Input from '@/app/_ui/components/Input/Input';
import MobileCard from '@/app/_ui/components/MobileCard/MobileCard';
import MobileCardList from '@/app/_ui/components/MobileCard/MobileCardList';
import Select from '@/app/_ui/components/Select/Select';
import SelectContent from '@/app/_ui/components/Select/SelectContent';
import SelectItem from '@/app/_ui/components/Select/SelectItem';
import SelectTrigger from '@/app/_ui/components/Select/SelectTrigger';
import SelectValue from '@/app/_ui/components/Select/SelectValue';
import Sheet from '@/app/_ui/components/Sheet/Sheet';
import SheetContent from '@/app/_ui/components/Sheet/SheetContent';
import SheetDescription from '@/app/_ui/components/Sheet/SheetDescription';
import SheetTitle from '@/app/_ui/components/Sheet/SheetTitle';
import Typography from '@/app/_ui/components/Typography/Typography';
import CoteriePreAdvice from '@/app/_vision/components/CoteriePreAdvice';
import { WINE_COLOUR_DOT } from '@/app/_wms/components/WineColourBadge';
import { WINE_COLOUR_LABELS } from '@/app/_wms/utils/wineColour';
import type { LogisticsShipment } from '@/database/schema';
import useTRPC, { useTRPCClient } from '@/lib/trpc/browser';
import fileHref from '@/utils/fileHref';
import formatPrice from '@/utils/formatPrice';

const HS_CODES = [
  { value: '22042100', label: 'Wine' },
  { value: '22041000', label: 'Sparkling' },
  { value: '22084000', label: 'Rum' },
  { value: '22083000', label: 'Whisky' },
  { value: '22030000', label: 'Beer' },
  { value: '22082000', label: 'Brandy' },
  { value: '22089090', label: 'Tequila/Spirit' },
  { value: '22085000', label: 'Gin' },
  { value: '22087000', label: 'Liquor' },
  { value: '22086000', label: 'Vodka' },
  { value: '22060000', label: 'Cider' },
];

const hsLabel = (code: string | null) => HS_CODES.find((h) => h.value === code)?.label ?? null;

/**
 * Whether a value is a complete LWIN, and so safe to show as mapped.
 *
 * A seven-digit stem names the wine but not the bottling, and an account
 * number from an invoice names nothing at all. Both used to carry the green
 * tick, which staff read as a line already dealt with.
 */
const isCompleteLwin = (value: string | null | undefined) =>
  /^\d{7}-\d{4}-\d{2}-\d{5}$/.test((value ?? '').trim());

/**
 * The standard codes, plus whatever this line already carries.
 *
 * HS_CODES lists eleven. Real lines carry national subheadings — 22042142,
 * 22042143, 22041011 — which are not among them, so the select had no matching
 * option and rendered "Not set" against a line that plainly had a code. Saving
 * that sheet then wiped a valid customs code with an empty one.
 */
/**
 * Whether a wine is deliberately non-vintage rather than missing its year
 *
 * LWIN states it in the code: the vintage segment of an NV wine reads 0000.
 * Where a line is unmapped the name usually says it instead — "Champagne Grand
 * Cru Terroirs NV".
 *
 * Counting these as incomplete put seven correctly recorded wines into a list
 * of things to fix, which is how a completeness check teaches people to ignore
 * it.
 *
 * @param lwin - The line's LWIN18, if it has one
 * @param productName - The name as billed
 * @returns Whether the absence of a vintage is intentional
 */
type ItemSortKey = 'document' | 'product' | 'producer' | 'vintage' | 'lwin' | 'cases' | 'bottles' | 'cost';

const ITEM_SORTS: { key: ItemSortKey; label: string }[] = [
  { key: 'document', label: 'Document order' },
  { key: 'product', label: 'Wine' },
  { key: 'producer', label: 'Producer' },
  { key: 'vintage', label: 'Vintage' },
  { key: 'lwin', label: 'LWIN' },
  { key: 'cases', label: 'Cases' },
  { key: 'bottles', label: 'Bottles' },
  { key: 'cost', label: 'Cost per bottle' },
];

/** One comparison for every sort, so a header and the menu cannot disagree */
const compareItems = (
  key: ItemSortKey,
  a: {
    sortOrder?: number | null;
    productName: string;
    producer?: string | null;
    vintage?: number | null;
    lwin?: string | null;
    cases?: number | null;
    totalBottles?: number | null;
    productCostPerBottle?: number | null;
  },
  b: typeof a,
) => {
  const text = (x?: string | null, y?: string | null) =>
    (x ?? '').localeCompare(y ?? '', 'en', { sensitivity: 'base' });
  const num = (x?: number | null, y?: number | null) => (x ?? -Infinity) - (y ?? -Infinity);

  switch (key) {
    case 'product':
      // Name, then vintage, so the same wine's years sit together in order
      return text(a.productName, b.productName) || num(a.vintage, b.vintage);
    case 'producer':
      return text(a.producer, b.producer) || text(a.productName, b.productName) || num(a.vintage, b.vintage);
    case 'vintage':
      return num(a.vintage, b.vintage) || text(a.productName, b.productName);
    case 'lwin':
      return text(a.lwin, b.lwin);
    case 'cases':
      return num(a.cases, b.cases);
    case 'bottles':
      return num(a.totalBottles, b.totalBottles);
    case 'cost':
      return num(a.productCostPerBottle, b.productCostPerBottle);
    default:
      return num(a.sortOrder, b.sortOrder);
  }
};

const isNonVintage = (lwin: string | null, productName: string) =>
  /^\d{7}-0000-/.test(lwin ?? '') ||
  /\b(nv|non[-\s]?vintage|mv|multi[-\s]?vintage)\b/i.test(productName);

const hsOptionsFor = (current: string | null | undefined) => {
  const code = (current ?? '').trim();

  if (!code || HS_CODES.some((option) => option.value === code)) {
    return HS_CODES;
  }

  // The option renders as "value — label", so the label must not repeat the
  // code or it reads "22042143 — 22042143 — on this line".
  return [...HS_CODES, { value: code, label: 'already on this line' }];
};

type ShipmentStatus = LogisticsShipment['status'];
type ShipmentType = LogisticsShipment['type'];

const SHIPMENT_TYPE_LABELS: Record<ShipmentType, string> = {
  inbound: 'Import',
  outbound: 'Export',
  re_export: 'Re-Export',
  mainland_transfer: 'Mainland Transfer',
};

const TAB_IDS = ['overview', 'tracking', 'items', 'documents', 'costs'] as const;
type TabType = (typeof TAB_IDS)[number];

/**
 * Document types the invoice extractor reads for charges
 *
 * Mirrors LOGISTICS_TYPES in adminExtractShipmentInvoice: commercial invoices
 * and packing lists are goods and are deliberately not read for cost, so the
 * button is offered only when one of these is on file.
 */
const COST_DOCUMENT_TYPES = /gac|shipping|freight|customs|clearance|delivery_note|bill_of_lading|airway/i;

/** The documents listed under Vendor Bills on the Costs tab */
const VENDOR_BILL_TYPES = [
  'shipping_invoice',
  'gac_invoice',
  'commercial_invoice',
  'customs_declaration',
  'delivery_note',
  'other',
];

const SHIP_COST_CATEGORIES = [
  'freight',
  'insurance',
  'origin_handling',
  'destination_handling',
  'customs',
  'gov_fees',
  'delivery',
  'transportation',
  'other',
] as const;
type ShipCostCategory = (typeof SHIP_COST_CATEGORIES)[number];
const catLabel = (c: string) => c.replace(/_/g, ' ');
const ledgerSelectCls =
  'rounded-lg border border-border-primary bg-background-primary px-2.5 py-2 text-sm text-text-primary focus:border-text-primary focus:outline-none';

// Colour-coded tints per invoice/document, cycled — matches the group ledger.
const LEDGER_TINTS = [
  { card: 'border-blue-200 bg-blue-50/60 dark:border-blue-900/40 dark:bg-blue-900/10', accent: 'border-l-blue-400', dot: 'bg-blue-400' },
  { card: 'border-amber-200 bg-amber-50/60 dark:border-amber-900/40 dark:bg-amber-900/10', accent: 'border-l-amber-400', dot: 'bg-amber-400' },
  { card: 'border-violet-200 bg-violet-50/60 dark:border-violet-900/40 dark:bg-violet-900/10', accent: 'border-l-violet-400', dot: 'bg-violet-400' },
  { card: 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-900/40 dark:bg-emerald-900/10', accent: 'border-l-emerald-400', dot: 'bg-emerald-400' },
  { card: 'border-rose-200 bg-rose-50/60 dark:border-rose-900/40 dark:bg-rose-900/10', accent: 'border-l-rose-400', dot: 'bg-rose-400' },
  { card: 'border-slate-200 bg-slate-50/60 dark:border-slate-700/40 dark:bg-slate-800/20', accent: 'border-l-slate-400', dot: 'bg-slate-400' },
] as const;

/**
 * Shipment detail page with tabs
 */
const ShipmentDetailPage = () => {
  const params = useParams();
  const shipmentId = params.shipmentId as string;
  const api = useTRPC();
  const trpcClient = useTRPCClient();
  const [isApplyingTwins, setIsApplyingTwins] = useState(false);
  const router = useRouter();
  const _queryClient = useQueryClient();

  const searchParams = useSearchParams();
  const pathname = usePathname();
  const tabParam = searchParams.get('tab');
  // Kept in the URL so a refresh or a shared link opens the same tab
  const activeTab: TabType = (TAB_IDS as readonly string[]).includes(tabParam ?? '')
    ? (tabParam as TabType)
    : 'overview';
  const setActiveTab = (tab: TabType) => {
    const next = new URLSearchParams(searchParams.toString());
    if (tab === 'overview') next.delete('tab');
    else next.set('tab', tab);
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };
  /** The item row awaiting a delete confirmation */
  const [pendingRemoveItemId, setPendingRemoveItemId] = useState<string | null>(null);
  /** The line getting a second pack size, e.g. the 1 × 3 of a "7x6 + 1x3" row */
  const [splitItemId, setSplitItemId] = useState<string | null>(null);
  /** Drag-to-reorder: the line being dragged and the line it is over */
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);
  /** Narrowed to the wines whose lines disagree with the document */
  const [billedGapOnly, setBilledGapOnly] = useState(false);
  /** The cost line awaiting a delete confirmation */
  const [pendingDeleteCostLineId, setPendingDeleteCostLineId] = useState<string | null>(null);
  /** A shipment type chosen but not yet confirmed */
  const [pendingType, setPendingType] = useState<ShipmentType | null>(null);
  /** Blank means take today's market rate rather than a negotiated one */
  const [agreedRate, setAgreedRate] = useState('');
  /**
   * What the LWIN matcher said about each line it could not settle.
   *
   * Kept because the reasoning is the useful part: a refusal reported as a
   * number tells you seven lines need work, where the verdict and its
   * shortlist tell you which seven and what the choice is.
   */
  const [matchRows, setMatchRows] = useState<
    Record<string, { verdict: string; candidates: { lwin18: string; displayName: string; detail: string; score: number }[] }>
  >({});
  /** What the shipment is really billed in, where the import got it wrong */
  const [fxCurrency, setFxCurrency] = useState('');
  /**
   * Whether the item sheet's detail fields are showing.
   *
   * Controlled rather than left to the browser, because the moment they need
   * to be open is not something markup can know: latching a LWIN fills in the
   * producer, vintage, region, country, HS code and pack, and every one of
   * those landed in a collapsed section. "Review fields and save" was asking
   * for a review of fields nobody could see, so the way through was to save,
   * close the panel and open it again.
   */
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState('');
  const [isEditingTransitBoe, setIsEditingTransitBoe] = useState(false);
  const [editedTransitBoe, setEditedTransitBoe] = useState('');
  const [isEditingReExportBoe, setIsEditingReExportBoe] = useState(false);
  const [editedReExportBoe, setEditedReExportBoe] = useState('');
  const [isEditingAwb, setIsEditingAwb] = useState(false);
  const [editedAwb, setEditedAwb] = useState('');
  const [editingCostField, setEditingCostField] = useState<string | null>(null);
  const [editedCostValue, setEditedCostValue] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [newItem, setNewItem] = useState({
    productName: '',
    cases: '',
    bottlesPerCase: '12',
    bottleSizeMl: '750',
    productCostPerBottle: '',
  });
  const [sheetItemId, setSheetItemId] = useState<string | null>(null);
  /**
   * Which gap the item list is narrowed to, if any.
   *
   * "1 without region" is the right thing to say and useless on its own: it
   * names a single line among a hundred and sixty-five and leaves you to find
   * it. The count is the handle — clicking it shows exactly those lines.
   */
  const [detailGap, setDetailGap] = useState<string | null>(null);
  /*
    How the lines are ordered and narrowed. Document order is the default, so
    the table reads against the invoice; sorting by wine lines up three
    vintages of one Meursault that the supplier listed apart.
  */
  const [itemSort, setItemSort] = useState<{ key: ItemSortKey; dir: 'asc' | 'desc' }>({
    key: 'document',
    dir: 'asc',
  });
  const [itemFilter, setItemFilter] = useState('');
  /** Items table narrowed to one owner's lines ('' = the shipment's owner), or null for all */
  const [ownerFilter, setOwnerFilter] = useState<string | null>(null);
  const [editingPackItemId, setEditingPackItemId] = useState<string | null>(null);
  const [editPack, setEditPack] = useState({ bottlesPerCase: '', bottleSizeMl: '' });
  const [sheetForm, setSheetForm] = useState({
    productName: '', producer: '', vintage: '', region: '',
    countryOfOrigin: '', hsCode: '', lwin: '', cases: '', bottlesPerCase: '',
    bottleSizeMl: '', productCostPerBottle: '',
    overrideOwnerId: '' as string | null, overrideOwnerName: '' as string | null,
    /** null inherits the shipment */
    notForSale: null as boolean | null,
    pickOnly: false,
  });

  const [isLoggingUpdate, setIsLoggingUpdate] = useState(false);
  // A status that needs the departure date first, and the date being typed
  const [departureFor, setDepartureFor] = useState<ShipmentStatus | null>(null);
  const [departedAt, setDepartedAt] = useState('');
  const { data: teamData } = useQuery(api.logistics.admin.getTeam.queryOptions());
  const { data: shipment, isLoading, isError, error, refetch } = useQuery({
    ...api.logistics.admin.getOne.queryOptions({ id: shipmentId }),
  });
  // Each wine's colour (Liv-ex, or as set by staff), for the dot beside its name
  const itemLwin7s = [
    ...new Set((shipment?.items ?? []).map((i) => i.lwin?.split('-')[0]).filter((v): v is string => !!v)),
  ].slice(0, 500);
  const { data: colourData } = useQuery({
    ...api.wms.admin.stock.colours.queryOptions({ lwin7s: itemLwin7s }),
    enabled: itemLwin7s.length > 0,
  });
  // Which shipment setting is open under its pill on the Items tab
  const [openSetting, setOpenSetting] = useState<'sale' | 'owner' | 'currency' | null>(null);
  const [showMoreItemActions, setShowMoreItemActions] = useState(false);

  const { mutate: updateStatus, isPending: isUpdatingStatus } = useMutation(
    api.logistics.admin.updateStatus.mutationOptions({
      onSuccess: () => {
        toast.success('Status updated');
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: updateShipment, isPending: isUpdatingShipment } = useMutation(
    api.logistics.admin.update.mutationOptions({
      onSuccess: () => {
        toast.success('Shipment updated');
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { data: partners } = useQuery({
    ...api.partners.getMany.queryOptions({ limit: 1000 }),
  });

  const { data: partnersList } = useQuery({
    ...api.partners.list.queryOptions(),
  });

  const { mutate: addItem, isPending: isAddingItemPending } = useMutation(
    api.logistics.admin.addItem.mutationOptions({
      onSuccess: () => {
        toast.success('Item added');
        setIsAddingItem(false);
        setNewItem({ productName: '', cases: '', bottlesPerCase: '12', bottleSizeMl: '750', productCostPerBottle: '' });
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: removeItem } = useMutation(
    api.logistics.admin.removeItem.mutationOptions({
      onSuccess: () => {
        toast.success('Item removed');
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: reorderItems, isPending: isReordering } = useMutation(
    api.logistics.admin.reorderItems.mutationOptions({
      onSuccess: () => {
        toast.success('Order saved');
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
        void refetch();
      },
    }),
  );

  const { mutate: updateItem, isPending: isUpdatingItem } = useMutation(
    api.logistics.admin.updateItem.mutationOptions({
      onSuccess: (item) => {
        if (item?.fxNote) toast.warning(item.fxNote);
        else toast.success('Item updated');
        setSheetItemId(null);
        setEditingPackItemId(null);
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: syncToZoho, isPending: isSyncingToZoho } = useMutation(
    api.logistics.admin.syncItemsToZoho.mutationOptions({
      onSuccess: (result) => {
        const { created, updated, exists, skipped, errors } = result.summary;
        const parts = [
          `${created} created`,
          `${updated} updated`,
          `${exists} unchanged`,
        ];
        if (skipped > 0) parts.push(`${skipped} skipped`);
        if (errors > 0) parts.push(`${errors} errors`);
        const message = `Synced to Zoho: ${parts.join(', ')}`;
        if (result.success) {
          toast.success(message);
        } else {
          toast.warning(message);
        }
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: autoAssignHs, isPending: isAutoAssigningHs } = useMutation(
    api.logistics.admin.autoAssignHsCodes.mutationOptions({
      onSuccess: (result) => {
        toast.success(`HS codes assigned: ${result.updated} updated, ${result.skipped} skipped`);
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: backfillDetails, isPending: isBackfilling } = useMutation(
    api.logistics.admin.backfillItemDetails.mutationOptions({
      onSuccess: (result) => {
        const d = result.diagnostics;

        toast.success(
          `${result.regionsFilled} regions and ${result.hsFilled} HS codes filled` +
            (result.normalised > 0
              ? ` · ${result.normalised} off-menu subheadings pulled back onto a menu code`
              : '') +
            (result.hsFlagged > 0
              ? ` · ${result.hsFlagged} named like a spirit, check: ${result.flaggedExamples.slice(0, 3).join(', ')}`
              : ''),
          { duration: 8000 },
        );

        // Says what it saw, so a run that fills nothing is explicable rather
        // than just disappointing.
        if (result.regionsFilled === 0 || result.hsFilled === 0) {
          toast.info(
            `${d.total} lines · ${d.withLwin} have a LWIN, ${d.withNumericLwin} of those are numeric and can be looked up · ` +
              `${d.referenceMatches} found in the LWIN reference · ${d.hsAlreadySet} already had a valid HS code` +
              (d.hsInvalid > 0
                ? `, ${d.hsInvalid} held something that is not a code`
                : '') +
              ` · ${d.regionAlreadySet} already had a region`,
            { duration: 15000 },
          );
        }
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: repriceFromTotals, isPending: isRepricing } = useMutation(
    api.logistics.admin.repriceFromTotals.mutationOptions({
      onSuccess: (result) => {
        toast.success(
          `${result.corrected} lines re-costed from their invoice totals` +
            (result.circular > 0
              ? ` · ${result.circular} cannot be checked — their total was calculated from the price, so the invoice must be re-imported`
              : '') +
            (result.unchanged > 0 ? ` · ${result.unchanged} left alone` : '') +
            (result.withoutTotal > 0
              ? ` · ${result.withoutTotal} have no stated total and were left`
              : '') +
            ` · priced at ${result.rate} ${result.currency}/USD`,
          { duration: 10000 },
        );
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { data: lwinMismatches } = useQuery(
    api.logistics.admin.findLwinMismatches.queryOptions(),
  );

  const mismatchesForShipment = (lwinMismatches ?? []).filter(
    (row) => row.shipmentId === shipmentId,
  );

  // Which round of a large invoice's matching is running; 0 when none is
  const matchRound = useRef(0);
  const { mutate: autoMatchLwins, isPending: isMatchingLwins } = useMutation(
    api.logistics.admin.autoMatchLwins.mutationOptions({
      onSuccess: (result) => {
        const unmatched = Object.fromEntries(
          result.rows
            .filter((row) => !row.lwin)
            .map((row) => [
              row.itemId,
              { verdict: row.verdict, candidates: row.candidates },
            ]),
        );
        // A large invoice comes back in rounds: keep the earlier rounds' questions
        setMatchRows((current) => (matchRound.current > 0 ? { ...current, ...unmatched } : unmatched));
        if (result.remaining > 0 && matchRound.current < 6) {
          matchRound.current += 1;
          toast.info(`${result.applied} matched so far · matching the remaining ${result.remaining} lines…`);
          autoMatchLwins({ shipmentId, dryRun: false });
          void refetch();
          return;
        }
        matchRound.current = 0;
        // The ones it declined to guess are the actual work, so they lead.
        const byWinelabs = result.byWinelabs > 0 ? ` (${result.byWinelabs} by Wine Labs)` : '';
        toast.success(
          result.needsReview > 0
            ? `${result.applied} matched${byWinelabs} · ${result.needsReview} need a decision — each shows why and what it was choosing between`
            : `All ${result.applied} matched${byWinelabs}`,
        );
        // Wine Labs out of credits or unreachable: the register matched alone
        if (result.winelabsError) {
          toast.warning(`Wine Labs was not used for every line: ${result.winelabsError}`);
        }
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: setShipmentFx, isPending: isPricing } = useMutation(
    api.logistics.admin.setShipmentFx.mutationOptions({
      onSuccess: (result) => {
        toast.success(
          `${result.itemsPriced} lines priced at ${result.rate.toFixed(4)} ${result.currency}/USD (${result.rateSource})`,
        );
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  /**
   * Whether Clear all is armed.
   *
   * Resets itself shortly after arming, so a button left in the dangerous
   * state cannot be fired by someone returning to the tab later.
   */
  const [confirmClear, setConfirmClear] = useState(false);
  const [isZohoHistoryOpen, setIsZohoHistoryOpen] = useState(false);

  useEffect(() => {
    if (!confirmClear) return;

    const timer = setTimeout(() => setConfirmClear(false), 6000);

    return () => clearTimeout(timer);
  }, [confirmClear]);

  const { mutate: clearItems, isPending: isClearingItems } = useMutation(
    api.logistics.admin.clearShipmentItems.mutationOptions({
      onSuccess: (result) => {
        toast.success(`${result.removed} items removed`);
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const { mutate: calculateLandedCost, isPending: isCalculating } = useMutation(
    api.logistics.admin.calculateLandedCost.mutationOptions({
      onSuccess: (result) => {
        // Report LOGISTICS cost, not the blended landed-per-bottle (which
        // averages cheap and expensive wines and is meaningless).
        const logistics = result.items.reduce(
          (s, i) =>
            s +
            (i.freightAllocated ?? 0) +
            (i.handlingAllocated ?? 0) +
            (i.insuranceAllocated ?? 0) +
            (i.govFeesAllocated ?? 0),
          0,
        );
        const bottles = result.items.reduce((s, i) => s + i.totalBottles, 0);
        toast.success(
          `Landed cost applied — ${formatPrice(logistics, 'USD')} logistics${
            bottles ? ` (${formatPrice(logistics / bottles, 'USD')}/bottle)` : ''
          }`,
        );
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const [isSignOpen, setIsSignOpen] = useState(false);
  const [supplierAddress, setSupplierAddress] = useState('');
  const [signature, setSignature] = useState<string | null>(null);
  const [signedBy, setSignedBy] = useState('');

  const { mutate: generateDeliveryNote, isPending: isGeneratingDN } = useMutation(
    api.logistics.admin.generateInboundDeliveryNote.mutationOptions({
      onSuccess: (r) => {
        // Browsers block a window opened after a server call, so the PDF opens from the toast
        toast.success(
          `${r.deliveryNoteNumber} created — ${r.totalCases} cases, ${r.totalBottles} bottles`,
          {
            duration: 15000,
            action: { label: 'Open PDF', onClick: () => window.open(fileHref(r.fileUrl), '_blank', 'noopener') },
          },
        );
        setIsSignOpen(false);
        setSignature(null);
        setSignedBy('');
        void refetch();
      },
      onError: (e) => toast.error(e.message),
    }),
  );

  const { mutate: extractInvoice, isPending: isExtracting } = useMutation(
    api.logistics.admin.extractShipmentInvoice.mutationOptions({
      onSuccess: (r) => {
        toast.success(
          `Pulled ${r.chargeCount} charges from ${r.documentsParsed} invoice${
            r.documentsParsed !== 1 ? 's' : ''
          } — ${formatPrice(r.totalLogisticsUsd, 'USD')} logistics${
            r.currencies.length ? ` (${r.currencies.join(', ')})` : ''
          }`,
        );
        if (r.unresolvedCurrencies.length) {
          toast.warning(
            `No rate for ${r.unresolvedCurrencies.join(', ')}, so those invoices were not added. Enter their charges by hand.`,
          );
        }
        if (r.skippedPartnerDocuments.length) {
          toast.warning(
            `Not read because a partner uploaded them: ${r.skippedPartnerDocuments.join(', ')}. Check them and add the charges by hand.`,
          );
        }
        void refetch();
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  // Native cost ledger — add/delete manual lines
  const [newLine, setNewLine] = useState({
    category: 'freight' as ShipCostCategory,
    description: '',
    amount: '',
    currency: 'USD',
    fxToUsd: '1',
  });
  const { mutate: addCostLine, isPending: isAddingLine } = useMutation(
    api.logistics.admin.addShipmentCostLine.mutationOptions({
      onSuccess: () => {
        setNewLine((l) => ({ ...l, description: '', amount: '' }));
        void refetch();
      },
      onError: (error) => toast.error(error.message),
    }),
  );
  const { mutate: delCostLine } = useMutation(
    api.logistics.admin.deleteShipmentCostLine.mutationOptions({
      onSuccess: () => void refetch(),
      onError: (error) => toast.error(error.message),
    }),
  );

  const { mutate: deleteShipment, isPending: isDeleting } = useMutation(
    api.logistics.admin.delete.mutationOptions({
      onSuccess: () => {
        toast.success('Shipment deleted');
        router.push('/platform/admin/logistics/shipments');
      },
      onError: (error) => {
        toast.error(error.message);
      },
    }),
  );

  const handleStatusChange = (status: ShipmentStatus) => {
    if (shipment && status !== shipment.status && needsDepartureDate(shipment, status)) {
      setDepartedAt('');
      setDepartureFor(status);
      return;
    }
    updateStatus({ id: shipmentId, status });
  };

  const confirmDeparture = (withDate: boolean) => {
    if (!departureFor) return;
    updateStatus({ id: shipmentId, status: departureFor, departedAt: withDate && departedAt ? departedAt : undefined });
    setDepartureFor(null);
  };

  const handlePartnerChange = (partnerId: string) => {
    updateShipment({ id: shipmentId, partnerId: partnerId || null });
  };

  const handleAddItem = () => {
    if (!newItem.productName || !newItem.cases) {
      toast.error('Product name and cases are required');
      return;
    }
    addItem({
      shipmentId,
      productName: newItem.productName,
      cases: parseInt(newItem.cases, 10),
      bottlesPerCase: parseInt(newItem.bottlesPerCase, 10) || 12,
      bottleSizeMl: parseInt(newItem.bottleSizeMl, 10) || 750,
      productCostPerBottle: newItem.productCostPerBottle ? parseFloat(newItem.productCostPerBottle) : undefined,
    });
  };

  /**
   * Map every line whose wine another line has already settled
   *
   * Called imperatively rather than through the mutation hook so the whole set
   * is one action: one refetch and one message at the end, instead of a toast
   * and a reload per line. The lines are only ever ones whose names agree
   * exactly with something already mapped, so there is no judgement in here to
   * take away from anyone.
   */
  const applyTwins = async (
    rows: { item: { id: string; productName: string }; twin: { lwin18: string } }[],
  ) => {
    setIsApplyingTwins(true);

    let mapped = 0;
    const failed: string[] = [];

    for (const row of rows) {
      try {
        await trpcClient.logistics.admin.updateItem.mutate({
          itemId: row.item.id,
          lwin: row.twin.lwin18,
        });
        mapped += 1;
      } catch {
        failed.push(row.item.productName);
      }
    }

    setIsApplyingTwins(false);
    void refetch();

    if (failed.length > 0) {
      toast.warning(
        `Mapped ${mapped}, but ${failed.length} would not take: ${failed.join(', ')}`,
        { duration: 15000 },
      );

      return;
    }

    toast.success(`Mapped ${mapped} line${mapped === 1 ? '' : 's'} from wines already mapped`);
  };

  const handleLwinSelect = (_itemId: string, result: LwinLookupResult) => {
    // Auto-detect HS code: sparkling = 22041000, still wine = 22042100
    const text = `${result.classification ?? ''} ${result.displayName}`.toLowerCase();
    const isSparkling = ['champagne', 'sparkling', 'cava', 'prosecco', 'cremant', 'sekt', 'spumante']
      .some((t) => text.includes(t));

    // Populate the sheet form so the user can review before saving
    setSheetForm((f) => ({
      ...f,
      lwin: result.lwin18,
      // The chosen record names the wine, so the line takes its name
      productName:
        result.displayName && result.displayName !== 'Custom Product'
          ? result.displayName
          : f.productName,
      producer: result.producer || f.producer,
      vintage: result.vintage ? String(result.vintage) : f.vintage,
      region: result.region || f.region,
      countryOfOrigin: result.country || f.countryOfOrigin,
      hsCode: isSparkling ? '22041000' : '22042100',
      bottlesPerCase: String(result.caseSize),
      bottleSizeMl: String(result.bottleSizeMl),
    }));
    // It has just written six fields; showing them is the review it asks for
    setDetailsOpen(true);
    toast.success('LWIN matched — review the details below and save');
  };

  const handleSavePack = (itemId: string) => {
    const bpc = parseInt(editPack.bottlesPerCase, 10);
    const bsml = parseInt(editPack.bottleSizeMl, 10);
    if (!bpc || bpc < 1 || !bsml || bsml < 1) return;
    updateItem({ itemId, bottlesPerCase: bpc, bottleSizeMl: bsml });
    setEditingPackItemId(null);
  };

  const handleUseSupplierSku = (itemId: string, supplierSku: string) => {
    updateItem({
      itemId,
      lwin: supplierSku, // Use supplier SKU as the identifier
      supplierSku: supplierSku,
    });
  };

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Icon icon={IconLoader2} className="animate-spin" size="lg" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-8">
        <Card>
          <CardContent className="p-12 text-center">
            <Typography variant="headingSm" className="text-text-danger mb-2">
              Error loading shipment
            </Typography>
            <Typography variant="bodySm" colorRole="muted">
              {error?.message || 'An unexpected error occurred'}
            </Typography>
            <div className="mt-4">
              <Link href="/platform/admin/logistics/shipments">
                <Button variant="outline" size="sm">
                  <Icon icon={IconArrowLeft} size="sm" className="mr-2" />
                  Back to list
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!shipment) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-8">
        <Card>
          <CardContent className="p-12 text-center">
            <Typography variant="headingSm">Shipment not found</Typography>
            <Typography variant="bodySm" colorRole="muted" className="mt-2">
              The shipment with ID {shipmentId} does not exist.
            </Typography>
            <div className="mt-4">
              <Link href="/platform/admin/logistics/shipments">
                <Button variant="outline" size="sm">
                  <Icon icon={IconArrowLeft} size="sm" className="mr-2" />
                  Back to list
                </Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  /**
   * The one thing to do next, derived from where the shipment stands
   *
   * An import at the warehouse is waiting to be received; once delivered its
   * wine is in stock. An export or transfer is worked from its export job.
   */
  const nextStep = (() => {
    if (shipment.type === 'inbound') {
      if (shipment.status === 'at_warehouse' || shipment.status === 'partially_received') {
        return { label: 'Receive into warehouse', href: `/platform/admin/wms/receive/${shipmentId}` };
      }
      if (shipment.status === 'delivered') {
        return { label: 'View stock', href: '/platform/admin/stock-explorer' };
      }
      return null;
    }
    if (shipment.jobNumber && shipment.jobKind === 'export') {
      return { label: 'Open export job', href: `/platform/admin/logistics/exports/${shipmentId}` };
    }
    return null;
  })();

  const tabs: { id: TabType; label: string; icon: typeof IconPackage }[] = [
    { id: 'overview', label: 'Overview', icon: IconFileText },
    { id: 'tracking', label: 'Tracking', icon: IconRefresh },
    { id: 'items', label: `Items (${shipment.items?.length ?? 0})`, icon: IconPackage },
    { id: 'documents', label: `Documents (${shipment.documents?.length ?? 0})`, icon: IconUpload },
    { id: 'costs', label: 'Costs', icon: IconCalculator },
  ];

  return (
    // The items table uses the whole screen: invoices run to 200+ lines and ten columns
    <div
      className={`mx-auto w-full px-4 py-6 sm:px-6 sm:py-8 ${
        activeTab === 'items' ? 'max-w-[120rem] xl:px-10' : 'container max-w-5xl'
      }`}
    >
      <div className="space-y-6">
        {/* Header */}
        {/* Name and route get the full width; the actions sit on their own row beneath */}
        <div className="flex flex-col gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-4">
            <div className="min-w-0">
              {/* The house breadcrumb; the title below stays click-to-rename */}
              <nav
                aria-label="Breadcrumb"
                className="mb-1 flex flex-wrap items-center gap-1.5 text-sm text-text-muted"
              >
                <Link href="/platform/admin/home" className="transition-colors hover:text-text-primary">
                  Admin
                </Link>
                <IconChevronRight className="size-4" />
                <Link href="/platform/admin/logistics" className="transition-colors hover:text-text-primary">
                  Logistics
                </Link>
                <IconChevronRight className="size-4" />
                <Link
                  href="/platform/admin/logistics/shipments"
                  className="transition-colors hover:text-text-primary"
                >
                  Shipments
                </Link>
                <IconChevronRight className="size-4" />
                <span className="text-text-primary">{shipment.shipmentNumber}</span>
              </nav>
              <div className="flex items-center gap-3">
                {isEditingName ? (
                  <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = editedName.trim();
                      if (trimmed !== (shipment.name ?? '')) {
                        updateShipment({
                          id: shipmentId,
                          name: trimmed || null,
                        });
                      }
                      setIsEditingName(false);
                    }}
                  >
                    <Input
                      value={editedName}
                      onChange={(e) => setEditedName(e.target.value)}
                      className="h-9 w-64 text-lg font-semibold"
                      placeholder="e.g. RAREWINE Air freight 1"
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setIsEditingName(false);
                          setEditedName(shipment.name ?? '');
                        }
                      }}
                    />
                    <Button type="submit" variant="ghost" size="sm">
                      <Icon icon={IconCheck} size="sm" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setIsEditingName(false);
                        setEditedName(shipment.name ?? '');
                      }}
                    >
                      <Icon icon={IconX} size="sm" />
                    </Button>
                  </form>
                ) : (
                  <button
                    className="flex min-w-0 items-center gap-2 text-left"
                    onClick={() => {
                      setEditedName(shipment.name ?? '');
                      setIsEditingName(true);
                    }}
                  >
                    <h1 className="min-w-0 text-xl font-semibold tracking-tight text-text-primary sm:text-2xl">
                      {/* Supplier references arrive in capitals; read them as a name */}
                      {displayCase(shipment.name) || shipment.shipmentNumber}
                    </h1>
                    <Icon
                      icon={IconPencil}
                      size="sm"
                      className="text-text-muted"
                    />
                  </button>
                )}
                <ShipmentStatusBadge status={shipment.status} />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted">
                {shipment.name && (
                  <>
                    <span className="whitespace-nowrap font-mono">{shipment.shipmentNumber}</span>
                    <span>·</span>
                  </>
                )}
                <ShipmentTypeBadge type={shipment.type} />
                <span className="whitespace-nowrap">
                  <span aria-hidden>· </span>
                  {shipment.originCity || shipment.originCountry || 'Origin'} →{' '}
                  {shipment.destinationCity || shipment.destinationWarehouse || 'Destination'}
                </span>
                {shipment.jobNumber && shipment.jobKind === 'export' && (
                  <span className="whitespace-nowrap">
                    <span aria-hidden>· </span>
                    <Link
                      href={`/platform/admin/logistics/exports/${shipmentId}`}
                      className="font-medium text-text-primary hover:underline"
                    >
                      Export job <span className="font-mono">{shipment.jobNumber}</span> →
                    </Link>
                  </span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {nextStep && (
              <Link
                href={nextStep.href}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-text-primary px-3 text-sm font-medium text-surface-primary transition-opacity hover:opacity-90"
              >
                {nextStep.label}
                <Icon icon={IconArrowRight} size="sm" />
              </Link>
            )}
            {/* Quotes are for choosing a forwarder; once booked or moving there is nothing to quote */}
            {shipment.status === 'draft' && (
              <Link
                href={`/platform/admin/logistics/requests/new?sourceType=shipment&sourceId=${shipmentId}`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-primary px-3 text-sm font-medium text-text-primary transition-colors hover:bg-fill-primary-hover"
              >
                Get freight quotes
              </Link>
            )}
            <button
              type="button"
              onClick={() => setIsLoggingUpdate(true)}
              className="inline-flex h-8 items-center rounded-lg border border-border-primary px-3 text-sm font-semibold text-text-primary transition-colors hover:bg-fill-primary-hover"
            >
              Update
            </button>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              <Icon icon={IconRefresh} size="sm" />
            </Button>
            <Select value={shipment.status} onValueChange={handleStatusChange} disabled={isUpdatingStatus}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SHIPMENT_STATUSES.map((opt) => (
                  <SelectItem key={opt.key} value={opt.key}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {showDeleteConfirm ? (
              <div className="flex items-center gap-1">
                <Button
                  colorRole="danger"
                  size="sm"
                  onClick={() => deleteShipment({ id: shipmentId })}
                  disabled={isDeleting}
                >
                  <ButtonContent iconLeft={IconTrash}>Confirm</ButtonContent>
                </Button>
                <Button variant="outline" size="sm" onClick={() => setShowDeleteConfirm(false)}>
                  <Icon icon={IconX} size="sm" />
                </Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setShowDeleteConfirm(true)}>
                <Icon icon={IconTrash} size="sm" />
              </Button>
            )}
          </div>
        </div>

        {/* What moves it on next, and how fresh the news is: the line the board and the morning post read */}
        {(shipment.nextAction || shipment.lastUpdateAt || shipment.eta) && (
          <button
            type="button"
            onClick={() => setIsLoggingUpdate(true)}
            className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-border-muted bg-surface-primary px-4 py-3 text-left text-sm transition-colors hover:bg-fill-primary-hover"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-xs font-semibold uppercase tracking-wider text-text-muted">Next action</span>
              <span className="text-text-primary">
                {shipment.nextAction ?? 'None set'}
                {shipment.nextActionOwnerId && (
                  <span className="text-text-muted">
                    {' · '}
                    {teamData?.team.find((m) => m.id === shipment.nextActionOwnerId)?.name ?? 'Owner'}
                  </span>
                )}
              </span>
            </span>
            {shipment.eta && (
              <span className="text-text-muted">
                ETA {new Date(shipment.eta).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                {', '}
                <span className={shipment.etaConfirmed ? 'font-semibold text-emerald-700 dark:text-emerald-400' : ''}>
                  {shipment.etaConfirmed ? 'confirmed' : 'estimate'}
                </span>
              </span>
            )}
            <span className="text-text-muted">
              Last news{' '}
              {new Date(shipment.lastUpdateAt ?? shipment.createdAt).toLocaleDateString('en-GB', {
                day: '2-digit',
                month: 'short',
              })}
            </span>
          </button>
        )}

        <LogUpdateSheet shipment={isLoggingUpdate ? shipment : null} onClose={() => setIsLoggingUpdate(false)} />

        <Dialog open={Boolean(departureFor)} onOpenChange={(open) => !open && setDepartureFor(null)}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>When did it depart?</DialogTitle>
              <DialogDescription>
                No departure is recorded yet. Members see this date on their incoming wine.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 flex flex-col gap-4">
              <Input
                type="date"
                value={departedAt}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(event) => setDepartedAt(event.target.value)}
                aria-label="Departure date"
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => confirmDeparture(false)}>
                  {departureFor === 'in_transit' ? 'Use today' : 'Not known'}
                </Button>
                <Button size="sm" onClick={() => confirmDeparture(true)} disabled={!departedAt}>
                  Save
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>

        {/* Status Stepper */}
        <Card>
          <CardContent className="p-4">
            <ShipmentStatusStepper
              currentStatus={shipment.status}
              shipmentType={shipment.type}
              onStatusClick={handleStatusChange}
              isUpdating={isUpdatingStatus}
            />
          </CardContent>
        </Card>

        {/* Tabs */}
        <div className="flex gap-1 border-b border-border-muted overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 border-b-2 px-4 py-2 text-sm font-medium whitespace-nowrap ${
                activeTab === tab.id
                  ? 'border-text-primary text-text-primary'
                  : 'border-transparent text-text-muted hover:border-border-muted hover:text-text-primary'
              }`}
            >
              <Icon icon={tab.icon} size="sm" />
              {tab.label}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {activeTab === 'overview' && (
          <div className="grid gap-6 md:grid-cols-2">
            <Card>
              <CardContent className="p-6">
                <Typography variant="headingSm" className="mb-4">
                  Shipment Details
                </Typography>
                <dl className="space-y-3">
                  <div className="flex justify-between items-center">
                    <dt className="text-text-muted">Partner</dt>
                    <dd>
                      <Select
                        value={shipment.partnerId ?? ''}
                        onValueChange={handlePartnerChange}
                        disabled={isUpdatingShipment}
                      >
                        <SelectTrigger className="w-44">
                          <SelectValue placeholder="Select partner..." />
                        </SelectTrigger>
                        <SelectContent>
                          {partners?.map((partner) => (
                            <SelectItem key={partner.id} value={partner.id}>
                              {partner.businessName}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-text-muted">Type</dt>
                    <dd>
                      <Select
                        value={pendingType ?? shipment.type}
                        onValueChange={(value: ShipmentType) => {
                          setPendingType(value === shipment.type ? null : value);
                        }}
                        disabled={isUpdatingShipment}
                      >
                        <SelectTrigger className="h-8 w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {(Object.keys(SHIPMENT_TYPE_LABELS) as ShipmentType[]).map((type) => (
                            <SelectItem key={type} value={type}>
                              {SHIPMENT_TYPE_LABELS[type]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </dd>
                  </div>
                  {pendingType && (
                    <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-3 dark:border-amber-900/40 dark:bg-amber-900/10">
                      <InlineConfirm
                        message={`Change this shipment from ${SHIPMENT_TYPE_LABELS[shipment.type]} to ${SHIPMENT_TYPE_LABELS[pendingType]}? Its status steps change with it.`}
                        confirmLabel="Change type"
                        isPending={isUpdatingShipment}
                        onConfirm={() => {
                          updateShipment({ id: shipmentId, type: pendingType });
                          setPendingType(null);
                        }}
                        onCancel={() => setPendingType(null)}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <dt className="text-text-muted">Transport</dt>
                    <dd>
                      <Select
                        value={shipment.transportMode}
                        onValueChange={(value: 'sea_fcl' | 'sea_lcl' | 'air' | 'road') => {
                          updateShipment({ id: shipmentId, transportMode: value });
                        }}
                      >
                        <SelectTrigger className="h-8 w-36">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="sea_fcl">Sea FCL</SelectItem>
                          <SelectItem value="sea_lcl">Sea LCL</SelectItem>
                          <SelectItem value="air">Air</SelectItem>
                          <SelectItem value="road">Road</SelectItem>
                        </SelectContent>
                      </Select>
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Carrier</dt>
                    <dd>
                      <EditableField
                        value={shipment.carrierName}
                        placeholder="Carrier"
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, carrierName: String(v ?? '') })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Origin city</dt>
                    <dd>
                      <EditableField
                        value={shipment.originCity}
                        placeholder="City"
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, originCity: String(v ?? '') })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Origin country</dt>
                    <dd>
                      <EditableField
                        value={shipment.originCountry}
                        placeholder="Country"
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, originCountry: String(v ?? '') })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Destination city</dt>
                    <dd>
                      <EditableField
                        value={shipment.destinationCity}
                        placeholder="City"
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, destinationCity: String(v ?? '') })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Destination warehouse</dt>
                    <dd>
                      <EditableField
                        value={shipment.destinationWarehouse}
                        placeholder="Warehouse"
                        disabled={isUpdatingShipment}
                        onSave={(v) =>
                          updateShipment({ id: shipmentId, destinationWarehouse: String(v ?? '') })
                        }
                      />
                    </dd>
                  </div>
                  {shipment.transportMode === 'air' ? (
                    <div className="flex justify-between">
                      <dt className="text-text-muted">AWB #</dt>
                      <dd className="font-mono">
                        {isEditingAwb ? (
                          <form
                            className="flex items-center gap-1"
                            onSubmit={(e) => {
                              e.preventDefault();
                              const trimmed = editedAwb.trim();
                              if (trimmed !== (shipment.awbNumber ?? '')) {
                                updateShipment({
                                  id: shipmentId,
                                  awbNumber: trimmed || undefined,
                                });
                              }
                              setIsEditingAwb(false);
                            }}
                          >
                            <Input
                              value={editedAwb}
                              onChange={(e) => setEditedAwb(e.target.value)}
                              className="h-7 w-40 font-mono text-sm"
                              placeholder="AWB number"
                              autoFocus
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setIsEditingAwb(false);
                                  setEditedAwb(shipment.awbNumber ?? '');
                                }
                              }}
                            />
                            <Button type="submit" variant="ghost" size="sm">
                              <Icon icon={IconCheck} size="sm" />
                            </Button>
                          </form>
                        ) : (
                          <button
                            type="button"
                            className="cursor-pointer hover:underline"
                            onClick={() => {
                              setEditedAwb(shipment.awbNumber ?? '');
                              setIsEditingAwb(true);
                            }}
                          >
                            {shipment.awbNumber || '-'}
                          </button>
                        )}
                      </dd>
                    </div>
                  ) : (
                    <>
                      <div className="flex justify-between">
                        <dt className="text-text-muted">Container #</dt>
                        <dd>
                          <EditableField
                            value={shipment.containerNumber}
                            placeholder="Container number"
                            mono
                            disabled={isUpdatingShipment}
                            onSave={(v) =>
                              updateShipment({ id: shipmentId, containerNumber: String(v ?? '') })
                            }
                          />
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-text-muted">BOL #</dt>
                        <dd>
                          <EditableField
                            value={shipment.blNumber}
                            placeholder="Bill of lading"
                            mono
                            disabled={isUpdatingShipment}
                            onSave={(v) => updateShipment({ id: shipmentId, blNumber: String(v ?? '') })}
                          />
                        </dd>
                      </div>
                    </>
                  )}
                  {shipment.type === 'inbound' && (
                    <>
                      <div className="flex justify-between">
                        <dt className="text-text-muted">Transit BOE #</dt>
                        <dd className="font-mono">
                          {isEditingTransitBoe ? (
                            <form
                              className="flex items-center gap-1"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const trimmed = editedTransitBoe.trim();
                                if (trimmed !== (shipment.transitBoeNumber ?? '')) {
                                  updateShipment({
                                    id: shipmentId,
                                    transitBoeNumber: trimmed || undefined,
                                  });
                                }
                                setIsEditingTransitBoe(false);
                              }}
                            >
                              <Input
                                value={editedTransitBoe}
                                onChange={(e) => setEditedTransitBoe(e.target.value)}
                                className="h-7 w-40 font-mono text-sm"
                                placeholder="DEC NO"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    setIsEditingTransitBoe(false);
                                    setEditedTransitBoe(shipment.transitBoeNumber ?? '');
                                  }
                                }}
                              />
                              <Button type="submit" variant="ghost" size="sm">
                                <Icon icon={IconCheck} size="sm" />
                              </Button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              className="cursor-pointer hover:underline"
                              onClick={() => {
                                setEditedTransitBoe(shipment.transitBoeNumber ?? '');
                                setIsEditingTransitBoe(true);
                              }}
                            >
                              {shipment.transitBoeNumber || '-'}
                            </button>
                          )}
                        </dd>
                      </div>
                      <div className="flex justify-between">
                        <dt className="text-text-muted">Re-Export BOE #</dt>
                        <dd className="font-mono">
                          {isEditingReExportBoe ? (
                            <form
                              className="flex items-center gap-1"
                              onSubmit={(e) => {
                                e.preventDefault();
                                const trimmed = editedReExportBoe.trim();
                                if (trimmed !== (shipment.reExportBoeNumber ?? '')) {
                                  updateShipment({
                                    id: shipmentId,
                                    reExportBoeNumber: trimmed || undefined,
                                  });
                                }
                                setIsEditingReExportBoe(false);
                              }}
                            >
                              <Input
                                value={editedReExportBoe}
                                onChange={(e) => setEditedReExportBoe(e.target.value)}
                                className="h-7 w-40 font-mono text-sm"
                                placeholder="RE BOE"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    setIsEditingReExportBoe(false);
                                    setEditedReExportBoe(shipment.reExportBoeNumber ?? '');
                                  }
                                }}
                              />
                              <Button type="submit" variant="ghost" size="sm">
                                <Icon icon={IconCheck} size="sm" />
                              </Button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              className="cursor-pointer hover:underline"
                              onClick={() => {
                                setEditedReExportBoe(shipment.reExportBoeNumber ?? '');
                                setIsEditingReExportBoe(true);
                              }}
                            >
                              {shipment.reExportBoeNumber || '-'}
                            </button>
                          )}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-6">
                <Typography variant="headingSm" className="mb-4">
                  Timeline
                </Typography>
                <dl className="space-y-3">
                  <div className="flex justify-between">
                    <dt className="text-text-muted">ETD</dt>
                    <dd>
                      <EditableField
                        type="date"
                        value={shipment.etd}
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, etd: v instanceof Date ? v : null })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">ATD</dt>
                    <dd>
                      <EditableField
                        type="date"
                        value={shipment.atd}
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, atd: v instanceof Date ? v : null })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">ETA</dt>
                    <dd>
                      <EditableField
                        type="date"
                        value={shipment.eta}
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, eta: v instanceof Date ? v : null })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">ATA</dt>
                    <dd>
                      <EditableField
                        type="date"
                        value={shipment.ata}
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, ata: v instanceof Date ? v : null })}
                      />
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-muted">Delivered</dt>
                    <dd>
                      <EditableField
                        type="date"
                        value={shipment.deliveredAt}
                        disabled={isUpdatingShipment}
                        onSave={(v) => updateShipment({ id: shipmentId, deliveredAt: v instanceof Date ? v : null })}
                      />
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
            <Card className="md:col-span-2">
              <CardContent className="p-6">
                <Typography variant="headingSm" className="mb-4">
                  Cargo Summary
                </Typography>
                <div className="grid gap-4 sm:grid-cols-4">
                  <div>
                    <Typography variant="bodyXs" colorRole="muted">
                      Total Cases
                    </Typography>
                    <Typography variant="headingMd">{shipment.totalCases ?? 0}</Typography>
                  </div>
                  <div>
                    <Typography variant="bodyXs" colorRole="muted">
                      Total Bottles
                    </Typography>
                    <Typography variant="headingMd">{shipment.totalBottles ?? 0}</Typography>
                  </div>
                  <div>
                    <Typography variant="bodyXs" colorRole="muted">
                      Weight (kg)
                    </Typography>
                    <Typography variant="headingMd">
                      {shipment.totalWeightKg?.toFixed(1) ?? '-'}
                    </Typography>
                  </div>
                  <div>
                    <Typography variant="bodyXs" colorRole="muted">
                      Landed Cost
                    </Typography>
                    <Typography variant="headingMd">
                      {shipment.totalLandedCostUsd
                        ? formatPrice(shipment.totalLandedCostUsd, 'USD')
                        : '-'}
                    </Typography>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === 'tracking' && (
          <div className="space-y-6">
            <ShipmentTracker
              shipmentId={shipmentId}
              hillebrandShipmentId={shipment.hillebrandShipmentId}
              originCity={shipment.originCity}
              originCountry={shipment.originCountry}
              destinationCity={shipment.destinationCity}
              destinationWarehouse={shipment.destinationWarehouse}
              status={shipment.status}
              etd={shipment.etd}
              atd={shipment.atd}
              eta={shipment.eta}
              ata={shipment.ata}
              deliveredAt={shipment.deliveredAt}
            />

            {/* Activity Log */}
            <Card>
              <CardContent className="p-6">
                <Typography variant="headingSm" className="mb-4">
                  Activity Log
                </Typography>
                <ActivityLog
                  activities={(shipment.activityLogs ?? []).map((log) => ({
                    id: log.id,
                    type: log.action,
                    description: log.notes ?? log.action,
                    createdAt: log.createdAt,
                    createdBy: log.user?.name ?? log.user?.email ?? null,
                    metadata: null,
                  }))}
                />
              </CardContent>
            </Card>
          </div>
        )}

        {activeTab === 'items' && (() => {
          const items = shipment.items ?? [];

          /*
            The lines know what they were billed in even when the shipment
            has not been stamped — anything imported before the importer
            recorded it would otherwise have no way to reach the rate control
            at all, which is how 165 euro lines came to sit with no cost and
            no button.
          */
          const billedCurrency =
            shipment.sourceCurrency ??
            items.find((item) => item.sourceCurrency)?.sourceCurrency ??
            null;
          // A partial code is not a mapping. Staff read the green tick as
          // work already done, so only a complete LWIN counts towards it.
          const mappedCount = items.filter((i) => isCompleteLwin(i.lwin)).length;
          // Any non-empty string used to count, so lines reading "Wine"
          // showed as complete while customs would reject them.
          const hsCount = items.filter((i) => isValidHsCode(i.hsCode)).length;
          const totalItems = items.length;
          const allHsSet = totalItems > 0 && hsCount === totalItems;

          /*
            Every press of Sync to Zoho is in the activity log with each
            line's outcome. The newest one says where each line stands now;
            a line added or re-mapped since is not in Zoho as it reads here.
          */
          const zohoSyncs = (shipment.activityLogs ?? [])
            .flatMap((log) => {
              const record = readZohoSync(log.action, log.metadata);
              return record ? [{ log, record }] : [];
            })
            .reverse();
          const lastZohoSync = zohoSyncs[0] ?? null;
          const zohoLineNote = (item: (typeof items)[number]) => {
            if (!lastZohoSync) return null;
            const state = zohoLineState(item, lastZohoSync.record);
            if (state.kind === 'failed') return `Zoho sync failed: ${state.error}`;
            if (state.kind === 'new') return 'Added since the last Zoho sync';
            if (state.kind === 'changed') return 'LWIN changed since the last Zoho sync';
            return null;
          };
          // Failed lines are counted as failed, not again as out of date
          const zohoOutOfDate = lastZohoSync
            ? items.filter((i) => {
                const kind = zohoLineState(i, lastZohoSync.record).kind;
                return kind === 'new' || kind === 'changed';
              }).length
            : 0;
          const zohoWho = (log: (typeof zohoSyncs)[number]['log']) =>
            log.user?.name ?? log.user?.email ?? 'unknown';
          const lwinSheetItem = items.find((i) => i.id === sheetItemId) ?? null;
          /*
            A wine mapped once is mapped for every line of it.

            This invoice carries Margaux three times and Opus One three times,
            differing only in vintage and format, and each was being searched
            for and chosen again from a list of five identically-named records.
            The LWIN7 identifies the wine; the vintage, pack and size come from
            the line itself, so the second and third lines are a click.
          */
          const wineKey = (name: string) =>
            name
              .toLowerCase()
              .replace(/\b(19|20)\d{2}\b/g, '')
              .replace(/[^a-z0-9]+/g, ' ')
              .trim();

          const mappedByWine = new Map<string, { lwin7: string; from: string }>();

          for (const item of items) {
            if (!isCompleteLwin(item.lwin) || !item.lwin) continue;

            const key = wineKey(item.productName);

            if (!mappedByWine.has(key)) {
              mappedByWine.set(key, {
                lwin7: item.lwin.slice(0, 7),
                from: item.vintage ? String(item.vintage) : item.productName,
              });
            }
          }

          /** The same wine's LWIN, recomposed for this line's own vintage and pack */
          const twinFor = (item: (typeof items)[number]) => {
            if (isCompleteLwin(item.lwin)) return null;

            const key = wineKey(item.productName);
            const exact = mappedByWine.get(key);

            /*
              A supplier names the same wine at different lengths.

              This invoice bills "Sassicaia, Tenuta San Guido" once and
              "Sassicaia, Tenuta San Guido, Bolgheri" four times — one wine,
              one LWIN, five lines that do not key alike. So a name whose words
              begin another name is taken as the same wine, provided the
              shorter one is specific enough to mean something: at least four
              words. "Opus One" is two, which is exactly why it must not match
              "Opus One, Overture" — a different wine that happens to start the
              same way.

              A near match is offered, never applied in bulk. Only names that
              agree exactly are safe to map without someone reading them.
            */
            const words = key.split(' ');

            const near =
              exact ??
              (words.length >= 4
                ? [...mappedByWine.entries()].find(([other]) => {
                    const otherWords = other.split(' ');
                    const shorter =
                      words.length < otherWords.length ? words : otherWords;
                    const longer =
                      words.length < otherWords.length ? otherWords : words;

                    return (
                      shorter.length >= 4 &&
                      shorter.every((word, index) => longer[index] === word)
                    );
                  })?.[1]
                : undefined);

            if (!near) return null;

            /*
              The vintage and pack go into the code's own digits, so they are
              never invented: a line with no vintage (unless it is a
              non-vintage wine, written 1000) or no bottles-per-case is left
              for someone to map by hand rather than given 0000 or a pack equal
              to the line's whole bottle count.
            */
            const vintage =
              item.vintage != null
                ? String(item.vintage).padStart(4, '0')
                : isNonVintage(item.lwin, item.productName)
                  ? '1000'
                  : null;

            if (!vintage || !item.bottlesPerCase) return null;

            return {
              from: near.from,
              exact: Boolean(exact),
              lwin18: [
                near.lwin7,
                vintage,
                String(item.bottlesPerCase).padStart(2, '0'),
                String(item.bottleSizeMl ?? 750).padStart(5, '0'),
              ].join('-'),
            };
          };

          /** Every line whose wine is already mapped under exactly the same name */
          const twinnable = items
            .map((item) => ({ item, twin: twinFor(item) }))
            .filter(
              (row): row is { item: (typeof items)[number]; twin: { from: string; exact: boolean; lwin18: string } } =>
                Boolean(row.twin?.exact),
            );

          /*
            The fields a line has to carry before it is worth anything
            downstream.

            A LWIN and an HS code get a shipment through customs; they do not
            get a wine onto a price sheet. Producer, region, country and
            vintage are what the catalogue, the stock explorer and every quote
            read, and a line missing them arrives in the warehouse as a name
            and a number — findable by nobody looking for a Bordeaux, a 2003,
            or anything by that producer.

            They are almost all derivable from the LWIN, which is why "Fill
            regions & HS codes" exists. What was missing was anything saying
            they were absent.
          */
          const DETAIL_FIELDS = [
            { label: 'producer', has: (i: (typeof items)[number]) => Boolean(i.producer?.trim()) },
            { label: 'region', has: (i: (typeof items)[number]) => Boolean(i.region?.trim()) },
            { label: 'country', has: (i: (typeof items)[number]) => Boolean(i.countryOfOrigin?.trim()) },
            {
              label: 'vintage',
              // Non-vintage is an answer, not a gap — see isNonVintage
              has: (i: (typeof items)[number]) =>
                i.vintage != null || isNonVintage(i.lwin, i.productName),
            },
          ];

          const missingFor = (item: (typeof items)[number]) =>
            DETAIL_FIELDS.filter((field) => !field.has(item)).map((field) => field.label);

          const detailedCount = items.filter((i) => missingFor(i).length === 0).length;

          /*
            Each wine checked against what its document billed, across all of
            its pack sizes at once: "7x6 + 1x3" is one billed row, so either
            line alone disagrees and the pair is what has to add up.
          */
          const billedGaps = findBilledBottleGaps(items);
          const gapByItem = new Map(
            [...billedGaps.values()].flatMap((gap) => gap.itemIds.map((id) => [id, gap] as const)),
          );
          const packsByWine = new Map<string, typeof items>();
          for (const i of items) {
            const key = wineGroupKey(i);
            packsByWine.set(key, [...(packsByWine.get(key) ?? []), i]);
          }

          /** One colour per owner, shared with the owners panel */
          const ownerTones = buildOwnerTones(items, shipment.partnerId);
          const multiOwner = ownerTones.size > 1;

          /** Narrowed to one gap when its count is clicked, else everything */
          const needle = itemFilter.trim().toLowerCase();
          const shownItems = (detailGap
            ? items.filter((i) => missingFor(i).includes(detailGap))
            : billedGapOnly
              ? items.filter((i) => gapByItem.has(i.id))
              : items
          )
            .filter((i) => ownerFilter === null || ownerKeyOf(i, shipment.partnerId) === ownerFilter)
            .filter(
              (i) =>
                !needle ||
                [i.productName, i.producer, i.lwin, i.supplierSku, i.vintage ? String(i.vintage) : null]
                  .filter(Boolean)
                  .some((field) => String(field).toLowerCase().includes(needle)),
            )
            .slice()
            .sort((a, b) => {
              const order = compareItems(itemSort.key, a, b);
              return itemSort.dir === 'asc' ? order : -order;
            });

          /*
            Dragging only means something in document order with every line
            showing: a filtered or re-sorted table has no single place to
            drop a line into.
          */
          // Columns with nothing in them are noise until landed cost is run
          const hasLanded = items.some((i) => i.landedCostPerBottle);
          const hasMargin = items.some((i) => i.marginPercent != null);
          const canDrag =
            itemSort.key === 'document' && itemSort.dir === 'asc' && !needle && !detailGap && !billedGapOnly;
          const documentOrder = items
            .slice()
            .sort((a, b) => compareItems('document', a, b))
            .map((i) => i.id);
          const groupedOrder = groupSameWineOrder(
            items.slice().sort((a, b) => compareItems('document', a, b)),
          );
          const packsApart = groupedOrder.some((id, index) => documentOrder[index] !== id);
          const dropOn = (targetId: string) => {
            if (!dragItemId || dragItemId === targetId) return;
            // Dropped below the line when moving down, above it when moving up
            const movingDown = documentOrder.indexOf(dragItemId) < documentOrder.indexOf(targetId);
            const order = documentOrder.filter((id) => id !== dragItemId);
            order.splice(order.indexOf(targetId) + (movingDown ? 1 : 0), 0, dragItemId);
            reorderItems({ shipmentId, itemIds: order });
          };

          /** A header sorts by its column; pressing it again turns the order round */
          const sortBy = (key: ItemSortKey) =>
            setItemSort((current) => ({
              key,
              dir: current.key === key && current.dir === 'asc' ? 'desc' : 'asc',
            }));
          const arrow = (key: ItemSortKey) =>
            itemSort.key === key ? (itemSort.dir === 'asc' ? ' ↑' : ' ↓') : '';
          const headerButton = 'uppercase tracking-wide hover:text-text-primary';

          /** Named per field, so it is obvious which repair is wanted */
          const missingByField = DETAIL_FIELDS.map((field) => ({
            label: field.label,
            count: items.filter((i) => !field.has(i)).length,
          })).filter((entry) => entry.count > 0);
          // Nothing left to map, code or describe, and no shortcut on offer
          const itemsReady =
            mappedCount === totalItems && allHsSet && detailedCount === totalItems && twinnable.length === 0;
          // Lines short of a LWIN, an HS code or their details, each counted once
          const linesToFix = items.filter(
            (i) => !isCompleteLwin(i.lwin) || !isValidHsCode(i.hsCode) || missingFor(i).length > 0,
          ).length;
          // Lines whose own for-sale answer disagrees with the shipment's; one that agrees is not news
          const linesDiffer = items.filter(
            (i) => i.notForSale != null && i.notForSale !== !!shipment.notForSale,
          ).length;
          const lineOwners = [
            ...new Set(
              items
                .map((i) =>
                  ownerKeyOf(i, shipment.partnerId) ? i.overrideOwnerName : shipment.partner?.businessName,
                )
                .filter((v): v is string => !!v)
                .map(cleanOwnerName),
            ),
          ];

          const totalCases = items.reduce((sum, i) => sum + (i.cases ?? 0), 0);
          const totalBottles = items.reduce((sum, i) => sum + (i.totalBottles ?? 0), 0);
          // Goods value, for checking against the invoice total. The column is
          // a per-bottle cost, so a column sum would be meaningless — it has to
          // be re-multiplied by the bottles on each line.
          const totalGoodsValue = items.reduce(
            (sum, i) => sum + (i.totalBottles ?? 0) * (i.productCostPerBottle ?? 0),
            0,
          );
          const pricedItems = items.filter((i) => i.productCostPerBottle != null).length;
          // What the supplier's invoice adds up to, in the currency it billed
          const invoiceValue = items.reduce((sum, i) => sum + (i.sourceTotal ?? 0), 0);
          // The header figures are entered against the document; the lines are
          // what was actually imported. Silent disagreement between them is how
          // a mis-read invoice reaches landed cost unnoticed.
          const casesDiffer =
            shipment.totalCases != null && shipment.totalCases !== totalCases;
          const bottlesDiffer =
            shipment.totalBottles != null && shipment.totalBottles !== totalBottles;

          const openSheet = (item: typeof items[number]) => {
            setSheetItemId(item.id);
            setDetailsOpen(!!item.lwin);
            setSheetForm({
              productName: item.productName,
              producer: item.producer ?? '',
              vintage: item.vintage ? String(item.vintage) : '',
              region: item.region ?? '',
              countryOfOrigin: item.countryOfOrigin ?? '',
              hsCode: item.hsCode ?? '',
              lwin: item.lwin ?? '',
              cases: String(item.cases),
              bottlesPerCase: String(item.bottlesPerCase || 12),
              bottleSizeMl: String(item.bottleSizeMl || 750),
              productCostPerBottle: item.productCostPerBottle ? String(item.productCostPerBottle) : '',
              overrideOwnerId: item.overrideOwnerId ?? null,
              overrideOwnerName: item.overrideOwnerName ?? null,
              notForSale: item.notForSale ?? null,
              pickOnly: !!item.pickOnly,
            });
          };

          const handleSaveSheet = () => {
            if (!sheetItemId) return;
            updateItem({
              itemId: sheetItemId,
              ...(sheetForm.productName && { productName: sheetForm.productName }),
              ...(sheetForm.lwin && { lwin: sheetForm.lwin }),
              producer: sheetForm.producer || null,
              vintage: sheetForm.vintage ? parseInt(sheetForm.vintage, 10) : null,
              region: sheetForm.region || null,
              countryOfOrigin: sheetForm.countryOfOrigin || null,
              hsCode: sheetForm.hsCode || null,
              cases: sheetForm.cases ? parseInt(sheetForm.cases, 10) : undefined,
              bottlesPerCase: sheetForm.bottlesPerCase ? parseInt(sheetForm.bottlesPerCase, 10) : null,
              bottleSizeMl: sheetForm.bottleSizeMl ? parseInt(sheetForm.bottleSizeMl, 10) : null,
              productCostPerBottle: sheetForm.productCostPerBottle ? parseFloat(sheetForm.productCostPerBottle) : null,
              overrideOwnerId: sheetForm.overrideOwnerId || null,
              overrideOwnerName: sheetForm.overrideOwnerName || null,
              notForSale: sheetForm.notForSale,
              pickOnly: sheetForm.notForSale === true && sheetForm.pickOnly,
            });
          };

          return (
            <div className="space-y-4">
              {/* Bought on a purchase: what each line is for when it lands (Buying) */}
              <ShipmentInstructions shipmentId={shipmentId} />
              {/* A generated LWIN carries the pack, vintage and bottle size in
                  its own digits, so it can be checked against the line it came
                  from. They disagree when the pack selector could not show the
                  line's real pack and quietly committed a different one. */}
              {mismatchesForShipment.length > 0 && (
                <Card className="border-amber-300 bg-amber-50 dark:border-amber-800 dark:bg-amber-900/20">
                  <CardContent className="px-6 py-4">
                    <Typography variant="bodySm" className="font-semibold text-amber-800 dark:text-amber-300">
                      {mismatchesForShipment.length} line
                      {mismatchesForShipment.length === 1 ? '' : 's'} carry a
                      LWIN that contradicts the line itself
                    </Typography>
                    <Typography variant="bodyXs" colorRole="muted" className="mt-0.5">
                      Check each against the supplier invoice and correct
                      whichever is wrong — the LWIN travels into the WMS as the
                      pack, onto case labels, and into picking.
                    </Typography>
                    <div className="mt-2 space-y-1">
                      {mismatchesForShipment.map((row) => (
                        <div key={row.itemId} className="text-xs">
                          <span className="font-medium">{row.productName}</span>
                          <span className="ml-1 font-mono text-text-muted">
                            {row.lwin}
                          </span>
                          <span className="block text-amber-700 dark:text-amber-400">
                            {row.differs.join(' · ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  </CardContent>
                </Card>
              )}

              {/*
                What the supplier's own paperwork says, beside what we hold.

                The document is the check on the import, not the other way
                round: every extraction fault this flow has had would have
                shown here as one number out of place.
              */}
              <ShipmentReconciliation
                shipmentId={shipmentId}
                declared={{
                  cases: shipment.declaredCases ?? null,
                  bottles: shipment.declaredBottles ?? null,
                  cartons: shipment.declaredCartons ?? null,
                  pallets: shipment.declaredPallets ?? null,
                  value: shipment.declaredValue ?? null,
                  currency: shipment.declaredCurrency ?? null,
                  source: shipment.declaredSource ?? null,
                  confirmedAt: shipment.declaredConfirmedAt ?? null,
                }}
                ours={{
                  cases: totalCases,
                  // Bottles billed loose, which is what a supplier's "bt"
                  // column totals — not every bottle in the shipment.
                  looseBottles: items.reduce(
                    (sum, i) => sum + (i.cases ? 0 : (i.totalBottles ?? 0)),
                    0,
                  ),
                  value: items.reduce(
                    (sum, i) => sum + (i.sourceTotal ?? 0),
                    0,
                  ),
                  currency: billedCurrency,
                }}
              />

              {totalItems > 0 && (
                <>
                {/*
                  What is on the shipment and whether it is in order, read at
                  a glance; the settings sit in pills beneath, and the matching
                  bars appear only while a line still needs mapping, coding or
                  describing.
                */}
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-xl bg-slate-50 px-4 py-3 dark:bg-slate-500/10">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">On this shipment</p>
                    <p className="text-xl font-semibold tabular-nums text-text-primary">
                      {totalCases} {totalCases === 1 ? 'case' : 'cases'}
                    </p>
                    <p className="text-xs tabular-nums text-text-muted">
                      {totalBottles.toLocaleString()} bottles · {totalItems} {totalItems === 1 ? 'line' : 'lines'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-sky-50 px-4 py-3 dark:bg-sky-500/10">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Invoice value</p>
                    <p className="text-xl font-semibold tabular-nums text-text-primary">
                      {invoiceValue > 0 && billedCurrency
                        ? `${billedCurrency} ${Math.round(invoiceValue).toLocaleString()}`
                        : totalGoodsValue > 0
                          ? `$${Math.round(totalGoodsValue).toLocaleString()}`
                          : '–'}
                    </p>
                    <p className="text-xs tabular-nums text-text-muted">
                      {invoiceValue > 0 && billedCurrency && billedCurrency !== 'USD' && totalGoodsValue > 0
                        ? `$${Math.round(totalGoodsValue).toLocaleString()}${shipment.fxRateToUsd ? ` at ${shipment.fxRateToUsd.toFixed(4)}` : ''}`
                        : pricedItems < totalItems
                          ? `${totalItems - pricedItems} unpriced`
                          : 'All lines priced'}
                    </p>
                  </div>
                  <div
                    className={`rounded-xl px-4 py-3 ${
                      itemsReady ? 'bg-emerald-50 dark:bg-emerald-500/10' : 'bg-amber-50 dark:bg-amber-500/10'
                    }`}
                  >
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Customs &amp; stock</p>
                    <p
                      className={`flex items-center gap-1.5 text-xl font-semibold ${
                        itemsReady ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {itemsReady ? (
                        <>
                          <Icon icon={IconCheck} size="sm" /> Ready
                        </>
                      ) : (
                        `${linesToFix} to fix`
                      )}
                    </p>
                    <p className="text-xs tabular-nums text-text-muted">
                      {itemsReady
                        ? `LWIN, HS codes and details on all ${totalItems}`
                        : `LWIN ${mappedCount}/${totalItems} · HS ${hsCount}/${totalItems} · Details ${detailedCount}/${totalItems}`}
                    </p>
                  </div>
                  {/* The newest Zoho sync, opening the full history, with the sync itself */}
                  <div className="rounded-xl bg-zinc-100 px-4 py-3 dark:bg-zinc-500/10">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-text-muted">Zoho</p>
                    <p className="flex items-center gap-1.5 text-xl font-semibold text-text-primary">
                      {lastZohoSync && (
                        <span
                          aria-hidden
                          className={`size-2 rounded-full ${
                            lastZohoSync.record.errors > 0
                              ? 'bg-red-500'
                              : zohoOutOfDate > 0 || lastZohoSync.record.skipped > 0
                                ? 'bg-amber-500'
                                : 'bg-green-600'
                          }`}
                        />
                      )}
                      {!lastZohoSync
                        ? 'Not synced'
                        : lastZohoSync.record.errors > 0
                          ? `${lastZohoSync.record.errors} failed`
                          : zohoOutOfDate > 0
                            ? `${zohoOutOfDate} to resync`
                            : 'Synced'}
                    </p>
                    <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-text-muted">
                      {lastZohoSync && (
                        <button
                          type="button"
                          onClick={() => setIsZohoHistoryOpen(true)}
                          className="hover:text-text-primary hover:underline"
                          title={`${zohoSyncedCount(lastZohoSync.record)} of ${lastZohoSync.record.total} lines · history (${zohoSyncs.length})`}
                        >
                          {format(new Date(lastZohoSync.log.createdAt), 'd MMM, HH:mm')} by {zohoWho(lastZohoSync.log)}
                        </button>
                      )}
                      {lastZohoSync && <span aria-hidden>·</span>}
                      <button
                        type="button"
                        onClick={() => syncToZoho({ shipmentId })}
                        disabled={isSyncingToZoho || !items.some((i) => i.lwin) || !allHsSet}
                        title={!allHsSet ? 'All items must have HS codes before syncing' : undefined}
                        className="font-semibold text-text-primary underline underline-offset-2 disabled:no-underline disabled:opacity-50"
                      >
                        {isSyncingToZoho ? 'Syncing…' : lastZohoSync ? 'Sync again' : 'Sync to Zoho'}
                      </button>
                    </p>
                  </div>
                </div>

                {!itemsReady && (
                <Card>
                  <CardContent className="space-y-3 px-6 py-4">
                    <>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Typography variant="bodyXs" className="font-medium">LWIN Mapping</Typography>
                        <div className="flex items-center gap-2">
                          {/*
                            Wines already settled, applied to the rest of their
                            lines at once. Four Sassicaia vintages share one
                            LWIN, and mapping the first told us everything
                            needed for the other three — leaving them as four
                            separate sheet visits was asking for the same
                            decision four times.
                          */}
                          {twinnable.length > 0 && (
                            <button
                              onClick={() => void applyTwins(twinnable)}
                              disabled={isApplyingTwins || isUpdatingItem}
                              className="flex items-center gap-1 text-xs font-medium text-text-primary hover:underline disabled:opacity-50"
                            >
                              <Icon icon={IconWand} size="sm" />
                              {isApplyingTwins
                                ? 'Mapping...'
                                : `Map ${twinnable.length} from wines already mapped`}
                            </button>
                          )}
                          {mappedCount < totalItems && (
                            <button
                              onClick={() => {
                                matchRound.current = 0;
                                autoMatchLwins({ shipmentId, dryRun: false });
                              }}
                              disabled={isMatchingLwins}
                              className="flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                            >
                              <Icon icon={IconWand} size="sm" />
                              {isMatchingLwins ? 'Matching...' : 'Match all'}
                            </button>
                          )}
                          <Typography variant="bodyXs" colorRole="muted">{mappedCount}/{totalItems}</Typography>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-fill-secondary">
                        <div
                          className={`h-1.5 rounded-full transition-all ${mappedCount === totalItems ? 'bg-green-500' : 'bg-amber-400'}`}
                          style={{ width: `${(mappedCount / totalItems) * 100}%` }}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <Typography variant="bodyXs" className="font-medium">HS Codes</Typography>
                        <div className="flex items-center gap-2">
                          {!allHsSet && (
                            <button
                              onClick={() => autoAssignHs({ shipmentId })}
                              disabled={isAutoAssigningHs}
                              className="flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                            >
                              <Icon icon={IconWand} size="sm" />
                              {isAutoAssigningHs ? 'Assigning...' : 'Auto-assign'}
                            </button>
                          )}
                          {/* The auto-assign above only touches LWIN-mapped
                              lines, which is why half a shipment stays blank.
                              This fills the region from the LWIN reference
                              first, then codes every line as wine or
                              sparkling. */}
                          <button
                            onClick={() =>
                              backfillDetails({ shipmentId, dryRun: false })
                            }
                            disabled={isBackfilling}
                            className="flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                          >
                            <Icon icon={IconWand} size="sm" />
                            {isBackfilling
                              ? 'Filling...'
                              : 'Fill regions & HS codes'}
                          </button>
                          <Typography variant="bodyXs" colorRole="muted">{hsCount}/{totalItems}</Typography>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-fill-secondary">
                        <div
                          className={`h-1.5 rounded-full transition-all ${allHsSet ? 'bg-green-500' : 'bg-red-400'}`}
                          style={{ width: `${(hsCount / totalItems) * 100}%` }}
                        />
                      </div>
                    </div>

                    {/*
                      Whether these wines can be found once they are stock.

                      Customs is satisfied by a LWIN and an HS code; a price
                      sheet is not. Without producer, region, country and
                      vintage a line reaches the warehouse as a name and a
                      number, invisible to anyone browsing by producer, region
                      or year — and nothing anywhere said so.
                    */}
                    <div>
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <Typography variant="bodyXs" className="font-medium">
                          Product details
                          {missingByField.length > 0 ? (
                            <span className="ml-2 font-normal">
                              {missingByField.map((entry, index) => (
                                <span key={entry.label}>
                                  {index > 0 ? (
                                    <span className="text-text-muted"> · </span>
                                  ) : null}
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDetailGap(
                                        detailGap === entry.label ? null : entry.label,
                                      )
                                    }
                                    title={`Show the ${entry.count} line${entry.count === 1 ? '' : 's'} with no ${entry.label}`}
                                    className={`underline-offset-2 hover:underline ${
                                      detailGap === entry.label
                                        ? 'font-semibold text-text-warning underline'
                                        : 'text-text-warning'
                                    }`}
                                  >
                                    {entry.count} without {entry.label}
                                  </button>
                                </span>
                              ))}
                            </span>
                          ) : null}
                        </Typography>
                        <div className="flex items-center gap-2">
                          {detailedCount < totalItems && (
                            <button
                              onClick={() =>
                                backfillDetails({ shipmentId, dryRun: false })
                              }
                              disabled={isBackfilling}
                              className="flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                            >
                              <Icon icon={IconWand} size="sm" />
                              {isBackfilling ? 'Filling...' : 'Fill from LWIN'}
                            </button>
                          )}
                          <Typography variant="bodyXs" colorRole="muted">
                            {detailedCount}/{totalItems}
                          </Typography>
                        </div>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-fill-secondary">
                        <div
                          className={`h-1.5 rounded-full transition-all ${detailedCount === totalItems ? 'bg-green-500' : 'bg-amber-400'}`}
                          style={{ width: `${(detailedCount / totalItems) * 100}%` }}
                        />
                      </div>
                      {detailedCount < totalItems ? (
                        <Typography variant="bodyXs" colorRole="muted" className="mt-1">
                          These are what the catalogue, stock explorer and quotes
                          read. Most fill in from the LWIN; a line with no LWIN
                          has to be told by hand.
                        </Typography>
                      ) : null}
                    </div>
                    </>
                  </CardContent>
                </Card>
                )}

                {/* The shipment's settings, each opening beneath when pressed */}
                <div className="flex flex-wrap items-center gap-2">
                  {(
                    [
                      {
                        key: 'sale',
                        label: shipment.notForSale ? 'Held for owner' : 'For sale',
                        note: linesDiffer > 0 ? `${linesDiffer} ${linesDiffer === 1 ? 'line differs' : 'lines differ'}` : `all ${totalItems} lines`,
                        warn: linesDiffer > 0,
                      },
                      {
                        key: 'owner',
                        label: lineOwners.length > 1 ? `${lineOwners.length} owners` : `Owner: ${lineOwners[0] ?? 'not set'}`,
                        note: null,
                        warn: lineOwners.length === 0,
                      },
                      {
                        key: 'currency',
                        label: billedCurrency
                          ? `${billedCurrency}${billedCurrency !== 'USD' && shipment.fxRateToUsd ? ` @ ${shipment.fxRateToUsd.toFixed(4)}` : ''}`
                          : 'No currency',
                        note:
                          billedCurrency && billedCurrency !== 'USD'
                            ? shipment.fxRateToUsd
                              ? `${shipment.fxRateSource ?? ''}${shipment.fxRateDate ? `, ${shipment.fxRateDate}` : ''}`
                              : 'not yet in USD'
                            : null,
                        warn: !billedCurrency || (billedCurrency !== 'USD' && !shipment.fxRateToUsd),
                      },
                    ] as const
                  ).map((pill) => {
                    const open = openSetting === pill.key;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenSetting(open ? null : pill.key)}
                        className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm transition-colors ${
                          open
                            ? 'border-text-primary bg-text-primary text-surface-primary'
                            : 'border-border-muted bg-surface-primary text-text-primary hover:border-text-primary'
                        }`}
                      >
                        {pill.label}
                        {pill.note && (
                          <span
                            className={
                              open ? 'opacity-70' : pill.warn ? 'font-medium text-text-warning' : 'text-text-muted'
                            }
                          >
                            · {pill.note}
                          </span>
                        )}
                        <IconChevronDown size={14} className={`opacity-60 transition-transform ${open ? 'rotate-180' : ''}`} />
                      </button>
                    );
                  })}
                </div>

                {openSetting && (
                <Card>
                  <CardContent className="space-y-3 px-6 py-4">

                    {/*
                      A supplier invoice is settled at one rate, so it converts
                      at one rate. Doing it per line is what turns 163 lines
                      into 163 calculations.
                    */}
                    {/*
                      Whether the goods are ours to sell at all. A client's
                      cellar coming into storage receives, locates and picks
                      like anything else, so nothing downstream can tell it
                      apart — it has to be said here, once, for the shipment.
                    */}
                    {openSetting === 'sale' && (
                    <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Typography variant="bodyXs" colorRole="muted">
                        {shipment.notForSale
                          ? 'Held for owner — kept out of the catalogue, price lists and quotes'
                          : 'For sale — listed once received'}
                      </Typography>
                      <button
                        onClick={() =>
                          updateShipment({
                            id: shipmentId,
                            notForSale: !shipment.notForSale,
                          })
                        }
                        disabled={isUpdatingShipment}
                        className="flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                      >
                        <Icon icon={IconLock} size="sm" />
                        {shipment.notForSale ? 'Mark for sale' : 'Hold for owner'}
                      </button>
                    </div>

                    {/*
                      Lines can answer for themselves, and the switch above
                      leaves those alone — so a shipment marked for sale could
                      still have every line held, with nothing on screen to say
                      why its wine never reached a price list.
                    */}
                    {(() => {
                      const ownAnswer = (shipment.items ?? []).filter(
                        (item) => item.notForSale != null,
                      );

                      if (ownAnswer.length === 0) return null;

                      const held = ownAnswer.filter((item) => item.notForSale).length;

                      return (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <Typography variant="bodyXs" colorRole="muted">
                            {ownAnswer.length} line{ownAnswer.length === 1 ? '' : 's'} set
                            individually
                            {held > 0 ? ` — ${held} held for owner whatever the shipment says` : ''}
                          </Typography>
                          <button
                            onClick={() =>
                              updateShipment({
                                id: shipmentId,
                                resetLineAvailability: true,
                              })
                            }
                            disabled={isUpdatingShipment}
                            className="text-xs text-text-primary hover:underline disabled:opacity-50"
                          >
                            Use the shipment setting for all lines
                          </button>
                        </div>
                      );
                    })()}
                    </>
                    )}

                    {/* One invoice, several owners: each line names its own */}
                    {openSetting === 'owner' && (
                    <ShipmentOwners
                      shipmentId={shipmentId}
                      shipmentPartner={
                        shipment.partnerId
                          ? { id: shipment.partnerId, name: shipment.partner?.businessName ?? 'Shipment owner' }
                          : null
                      }
                      items={(shipment.items ?? []).map((item) => ({
                        id: item.id,
                        productName: item.productName,
                        vintage: item.vintage ?? null,
                        cases: item.cases,
                        overrideOwnerId: item.overrideOwnerId ?? null,
                        overrideOwnerName: item.overrideOwnerName ?? null,
                        notForSale: item.notForSale ?? null,
                        pickOnly: !!item.pickOnly,
                      }))}
                      partners={partnersList ?? []}
                      shipmentHeld={!!shipment.notForSale}
                      activeOwnerKey={ownerFilter}
                      onOwnerFilter={setOwnerFilter}
                      onSaved={() => void refetch()}
                    />
                    )}

                    {/*
                      Shown for every shipment, not only the foreign ones.

                      It used to appear only when the currency read as non-USD,
                      which hid it in precisely the case that needs it: a
                      Wilkinson invoice names no currency, so a pound shipment
                      was stamped USD, looked domestic, and offered no way to
                      say otherwise. The prices stored are always the ones the
                      document billed, so naming the right currency here and
                      applying a rate repairs the figures rather than
                      compounding them.
                    */}
                    {openSetting === 'currency' ? (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <Typography variant="bodyXs" colorRole="muted">
                          {billedCurrency
                            ? `Billed in ${billedCurrency}`
                            : 'No currency recorded'}
                          {billedCurrency === 'USD'
                            ? ' · change it if this invoice was not in dollars'
                            : shipment.fxRateToUsd
                              ? ` · priced at ${shipment.fxRateToUsd.toFixed(4)} (${shipment.fxRateSource}${shipment.fxRateDate ? `, ${shipment.fxRateDate}` : ''})`
                              : ' · not yet priced in USD'}
                        </Typography>
                        <div className="flex items-center gap-2">
                          <Select
                            value={fxCurrency || billedCurrency || ''}
                            onValueChange={setFxCurrency}
                          >
                            <SelectTrigger className="h-8 w-24">
                              <SelectValue placeholder="Currency" />
                            </SelectTrigger>
                            <SelectContent>
                              {['GBP', 'EUR', 'USD', 'CHF', 'AED', 'HKD', 'JPY'].map(
                                (code) => (
                                  <SelectItem key={code} value={code}>
                                    {code}
                                  </SelectItem>
                                ),
                              )}
                            </SelectContent>
                          </Select>
                          <input
                            type="number"
                            step="0.0001"
                            min="0"
                            placeholder="Agreed rate"
                            value={agreedRate}
                            onChange={(event) => setAgreedRate(event.target.value)}
                            className="border-border-primary bg-fill-primary text-text-primary h-8 w-32 rounded-md border px-2 text-sm"
                          />
                          <button
                            onClick={() =>
                              setShipmentFx({
                                shipmentId,
                                agreedRate: agreedRate
                                  ? Number(agreedRate)
                                  : undefined,
                                // What it is actually billed in, which is not
                                // always what the import recorded.
                                currency:
                                  fxCurrency || billedCurrency || undefined,
                              })
                            }
                            disabled={isPricing}
                            className="flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                          >
                            <Icon icon={IconWand} size="sm" />
                            {isPricing
                              ? 'Pricing...'
                              : agreedRate
                                ? 'Apply rate'
                                : "Use today's rate"}
                          </button>
                          {/* A shipment imported before the price fix holds a
                              per-case figure in the per-bottle column. The
                              line totals were captured correctly, so it can be
                              repaired in place rather than cleared and
                              re-imported. */}
                          <button
                            onClick={() =>
                              repriceFromTotals({
                                shipmentId,
                                agreedRate: agreedRate
                                  ? Number(agreedRate)
                                  : undefined,
                              })
                            }
                            disabled={isRepricing}
                            className="flex items-center gap-1 text-xs text-text-primary hover:underline disabled:opacity-50"
                          >
                            <Icon icon={IconWand} size="sm" />
                            {isRepricing
                              ? 'Re-costing...'
                              : 'Re-cost from invoice totals'}
                          </button>
                        </div>
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
                )}
                </>
              )}

              {/* The client's wine at LCB Burton, raised as a UK move onto this shipment */}
              <ShipmentUkWinePanel shipmentId={shipmentId} onAdded={() => void refetch()} />

              {/* Goods coming into the UK bond: Coterie needs a pre-advice before it will book them in */}
              {(/^(gb|uk|united kingdom)$/i.test(shipment.destinationCountry?.trim() ?? '') ||
                /coterie/i.test(shipment.destinationWarehouse ?? '')) && (
                <CoteriePreAdvice shipmentId={shipmentId} shipmentNumber={shipment.shipmentNumber} />
              )}

              <Card>
                <CardContent className="p-6">
                  <div className="flex items-center justify-between mb-4">
                    <Typography variant="headingSm">Items</Typography>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      {/* Export and Clear all are occasional; they wait behind More */}
                      {showMoreItemActions && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={shownItems.length === 0}
                        title="Download these lines to check against the supplier invoice"
                        onClick={() => {
                          const blob = new Blob([buildShipmentItemsCsv(shownItems)], {
                            type: 'text/csv;charset=utf-8',
                          });
                          const url = URL.createObjectURL(blob);
                          const link = document.createElement('a');
                          link.href = url;
                          link.download = `${shipment.shipmentNumber}-items.csv`;
                          link.click();
                          URL.revokeObjectURL(url);
                        }}
                      >
                        <ButtonContent iconLeft={IconDownload}>Export CSV</ButtonContent>
                      </Button>
                      )}
                      <Link
                        href="/platform/admin/logistics/tools/pdf-extract"
                        title="Opens the PDF tool. Choose this shipment there to import the lines it reads."
                        className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-primary px-2 text-sm font-medium text-text-primary hover:bg-fill-muted"
                      >
                        <Icon icon={IconFileText} size="sm" />
                        Read items from PDF
                      </Link>
                      <Button size="sm" onClick={() => setIsAddingItem(true)}>
                        <ButtonContent iconLeft={IconPlus}>Add Item</ButtonContent>
                      </Button>
                      {/* Destructive, so last and quiet until armed */}
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-expanded={showMoreItemActions}
                        title="Export CSV, Clear all"
                        onClick={() => {
                          setShowMoreItemActions((open) => !open);
                          setConfirmClear(false);
                        }}
                      >
                        {showMoreItemActions ? <Icon icon={IconX} size="sm" /> : <Icon icon={IconDots} size="sm" />}
                      </Button>
                      {/*
                        A mis-imported document is a whole list of wrong lines.
                        Undoing that one trash icon at a time is the problem the
                        import had, not a fix for it.
                      */}
                      {showMoreItemActions && totalItems > 0 && (
                        <>
                        <Button
                          size="sm"
                          variant={confirmClear ? 'default' : 'ghost'}
                          colorRole={confirmClear ? 'danger' : 'muted'}
                          className={confirmClear ? undefined : 'hover:text-text-danger'}
                          onClick={() => {
                            // A browser confirm is suppressible — after a few
                            // dismissals Chrome offers to stop the page
                            // showing them, and from then on this button
                            // deletes the whole shipment on one click. The
                            // confirmation is in the page instead, where
                            // nothing can turn it off.
                            if (confirmClear) {
                              clearItems({
                                shipmentId,
                                expectedCount: totalItems,
                              });
                              setConfirmClear(false);
                              return;
                            }

                            setConfirmClear(true);
                          }}
                          disabled={isClearingItems}
                        >
                          <ButtonContent
                            iconLeft={isClearingItems ? IconLoader2 : IconTrash}
                          >
                            {isClearingItems
                              ? 'Removing...'
                              : confirmClear
                                ? `Delete all ${totalItems}? Tap again`
                                : 'Clear all'}
                          </ButtonContent>
                        </Button>
                        {confirmClear && !isClearingItems && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setConfirmClear(false)}
                          >
                            Cancel
                          </Button>
                        )}
                        </>
                      )}
                    </div>
                  </div>

                  <Dialog open={isZohoHistoryOpen} onOpenChange={setIsZohoHistoryOpen}>
                    <DialogContent className="max-w-lg">
                      <DialogHeader>
                        <DialogTitle>Zoho sync history</DialogTitle>
                        <DialogDescription>
                          Each sync creates or updates this shipment&apos;s wines as Zoho items.
                          Syncing again only adds what is missing, so it never makes duplicates.
                        </DialogDescription>
                      </DialogHeader>
                      <div className="mt-4 flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
                        {zohoSyncs.map(({ log, record }) => {
                          const problems = record.lines.filter(
                            (l) => l.status === 'error' || l.status === 'skipped',
                          );
                          return (
                            <div key={log.id} className="rounded-lg border border-border-muted p-3">
                              <div className="flex items-baseline justify-between gap-3">
                                <Typography variant="bodySm" className="font-medium">
                                  {format(new Date(log.createdAt), 'd MMM yyyy, HH:mm')}
                                </Typography>
                                <Typography variant="bodyXs" colorRole="muted">
                                  {zohoWho(log)}
                                </Typography>
                              </div>
                              <Typography variant="bodyXs" colorRole="muted" className="mt-1">
                                {log.notes}
                              </Typography>
                              {problems.length > 0 && (
                                <ul className="mt-2 flex flex-col gap-1">
                                  {problems.map((line) => (
                                    <li key={line.itemId} className="flex gap-1.5 text-xs">
                                      <Icon
                                        icon={IconAlertTriangle}
                                        size="sm"
                                        className={line.status === 'error' ? 'text-text-danger' : 'text-text-warning'}
                                      />
                                      <span>
                                        <span className="font-medium">{line.productName}</span>
                                        <span className="text-text-muted">
                                          {' '}— {line.status === 'error' ? line.error : 'skipped, no LWIN'}
                                        </span>
                                      </span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </DialogContent>
                  </Dialog>

                  {/* Add Item Form */}
                  {isAddingItem && (
                    <div className="mb-6 rounded-lg border border-text-primary/30 bg-text-primary/5 p-4">
                      <Typography variant="bodySm" className="mb-3 font-medium">
                        New Item
                      </Typography>
                      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
                          <label className="text-xs font-medium text-text-muted">Product Name</label>
                          <Input
                            placeholder="e.g. Chateau Margaux 2018"
                            value={newItem.productName}
                            onChange={(e) => setNewItem((p) => ({ ...p, productName: e.target.value }))}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-text-muted">Cases</label>
                          <Input
                            type="number"
                            placeholder="20"
                            value={newItem.cases}
                            onChange={(e) => setNewItem((p) => ({ ...p, cases: e.target.value }))}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-text-muted">Bottles/Case</label>
                          <Input
                            type="number"
                            value={newItem.bottlesPerCase}
                            onChange={(e) => setNewItem((p) => ({ ...p, bottlesPerCase: e.target.value }))}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-text-muted">Bottle Size</label>
                          <select
                            value={newItem.bottleSizeMl}
                            onChange={(e) => setNewItem((p) => ({ ...p, bottleSizeMl: e.target.value }))}
                            className="w-full rounded-lg border border-border-primary bg-fill-primary px-3 py-2 text-sm focus:border-text-primary focus:outline-none focus:ring-2 focus:ring-text-primary/20"
                          >
                            <option value="375">375ml (Half)</option>
                            <option value="500">500ml</option>
                            <option value="700">700ml</option>
                            <option value="750">750ml (Standard)</option>
                            <option value="1000">1000ml (1L)</option>
                            <option value="1500">1500ml (Magnum)</option>
                            <option value="3000">3000ml (Jeroboam)</option>
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-xs font-medium text-text-muted">Cost/Bottle (USD)</label>
                          <Input
                            type="number"
                            step="0.01"
                            placeholder="12.00"
                            value={newItem.productCostPerBottle}
                            onChange={(e) => setNewItem((p) => ({ ...p, productCostPerBottle: e.target.value }))}
                          />
                        </div>
                      </div>
                      <div className="mt-4 flex gap-2">
                        <Button size="sm" onClick={handleAddItem} disabled={isAddingItemPending}>
                          <ButtonContent iconLeft={isAddingItemPending ? IconLoader2 : IconPlus}>
                            {isAddingItemPending ? 'Adding...' : 'Add Item'}
                          </ButtonContent>
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setIsAddingItem(false)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Items Table */}
                  {!items.length ? (
                    <div className="flex flex-col items-center justify-center py-12 text-center">
                      <Icon icon={IconPackage} size="lg" className="mb-3 text-text-muted" />
                      <Typography variant="bodySm" colorRole="muted">
                        No items added yet
                      </Typography>
                      <Button
                        size="sm"
                        variant="outline"
                        className="mt-3"
                        onClick={() => setIsAddingItem(true)}
                      >
                        <ButtonContent iconLeft={IconPlus}>Add First Item</ButtonContent>
                      </Button>
                    </div>
                  ) : (
                    <>
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <input
                        value={itemFilter}
                        onChange={(e) => setItemFilter(e.target.value)}
                        placeholder="Filter by wine, producer, vintage or LWIN"
                        className="h-9 w-full rounded-lg border border-border-muted bg-surface-primary px-3 text-sm sm:w-80"
                      />
                      <select
                        value={itemSort.key}
                        onChange={(e) => setItemSort({ key: e.target.value as ItemSortKey, dir: 'asc' })}
                        aria-label="Sort lines"
                        className="h-9 rounded-lg border border-border-muted bg-surface-primary px-2 text-sm"
                      >
                        {ITEM_SORTS.map((option) => (
                          <option key={option.key} value={option.key}>
                            Sort: {option.label}
                          </option>
                        ))}
                      </select>
                      {itemSort.key !== 'document' && (
                        <button
                          type="button"
                          onClick={() => setItemSort((c) => ({ ...c, dir: c.dir === 'asc' ? 'desc' : 'asc' }))}
                          className="h-9 rounded-lg border border-border-muted px-3 text-xs font-semibold text-text-muted hover:text-text-primary"
                        >
                          {itemSort.dir === 'asc' ? 'A → Z / low → high' : 'Z → A / high → low'}
                        </button>
                      )}
                      {packsApart && (
                        <button
                          type="button"
                          onClick={() => {
                            setItemSort({ key: 'document', dir: 'asc' });
                            reorderItems({ shipmentId, itemIds: groupedOrder });
                          }}
                          disabled={isReordering}
                          title="Moves each wine's other pack sizes up under its first line, and keeps everything else in document order"
                          className="h-9 rounded-lg border border-border-muted px-3 text-xs font-semibold text-text-muted hover:text-text-primary disabled:opacity-50"
                        >
                          Group same wine
                        </button>
                      )}
                      {billedGaps.size > 0 && (
                        <button
                          type="button"
                          onClick={() => setBilledGapOnly((on) => !on)}
                          className="inline-flex h-9 items-center gap-1.5 rounded-full bg-amber-100 px-3 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
                          {billedGapOnly
                            ? 'Show all lines'
                            : `${billedGaps.size} wine${billedGaps.size === 1 ? ' differs' : 's differ'} from the document`}
                        </button>
                      )}
                      {canDrag && items.length > 1 && (
                        <span className="hidden text-xs text-text-muted lg:inline">
                          Drag ⠿ to move a line
                        </span>
                      )}
                      {(needle || itemSort.key !== 'document') && (
                        <span className="text-xs text-text-muted">
                          {shownItems.length} of {items.length} lines
                          {' · '}
                          <button
                            type="button"
                            onClick={() => {
                              setItemFilter('');
                              setItemSort({ key: 'document', dir: 'asc' });
                            }}
                            className="underline underline-offset-2"
                          >
                            Reset
                          </button>
                        </span>
                      )}
                    </div>
                    {/* Phones get one card per line below; a tap opens the same editor as the table */}
                    {/*
                      The table scrolls inside the card so its column titles and
                      totals stay in view on a 165-line shipment. A sticky header
                      cannot work against the page's own scroll here: the
                      horizontal-scroll wrapper is its scroll container.
                    */}
                    <div className="-mx-6 hidden max-h-[calc(100vh-11rem)] overflow-auto overscroll-contain md:block">
                      <table className="w-full text-sm">
                        <thead className="sticky top-0 z-10 bg-surface-primary shadow-[inset_0_-1px_0_0_var(--color-border-muted)]">
                          <tr className="text-left text-xs uppercase tracking-wide text-text-muted">
                            <th className="py-2 pl-6 pr-4">
                              <button type="button" onClick={() => sortBy('product')} className={headerButton}>
                                Product{arrow('product')}
                              </button>
                            </th>
                            <th className="py-2 pr-4">
                              <button type="button" onClick={() => sortBy('lwin')} className={headerButton}>
                                LWIN / SKU{arrow('lwin')}
                              </button>
                            </th>
                            <th className="py-2 pr-4">HS</th>
                            <th className="py-2 pr-4 text-center">Pack</th>
                            <th className="py-2 pr-4 text-right">
                              <button type="button" onClick={() => sortBy('cases')} className={headerButton}>
                                Cases{arrow('cases')}
                              </button>
                            </th>
                            <th className="py-2 pr-4 text-right">
                              <button type="button" onClick={() => sortBy('bottles')} className={headerButton}>
                                Bottles{arrow('bottles')}
                              </button>
                            </th>
                            <th className="py-2 pr-4 text-right">
                              <button type="button" onClick={() => sortBy('cost')} className={headerButton}>
                                Cost/Btl{arrow('cost')}
                              </button>
                            </th>
                            {hasLanded && <th className="py-2 pr-4 text-right">Landed/Btl</th>}
                            {hasMargin && <th className="py-2 pr-4 text-right">Margin</th>}
                            <th className="py-2 pr-6"></th>
                          </tr>
                        </thead>
                        <tbody>
                          {detailGap && (
                            <tr>
                              <td colSpan={11} className="bg-fill-warning/10 px-6 py-2">
                                <span className="text-xs text-text-warning">
                                  Showing {shownItems.length} line
                                  {shownItems.length === 1 ? '' : 's'} with no{' '}
                                  {detailGap}.{' '}
                                  <button
                                    type="button"
                                    onClick={() => setDetailGap(null)}
                                    className="font-medium underline underline-offset-2"
                                  >
                                    Show all {items.length}
                                  </button>
                                </span>
                              </td>
                            </tr>
                          )}
                          {shownItems.map((item, rowIndex) => {
                            /*
                              Pack sizes of one wine read as one block: a
                              bracket down their left edge where they sit
                              together, the wine named in full once, and
                              "↳" on the lines that follow.
                            */
                            const wineKey = wineGroupKey(item);
                            const winePacks = packsByWine.get(wineKey) ?? [];
                            const inGroup = winePacks.length > 1;
                            const prevSame =
                              inGroup && rowIndex > 0 && wineGroupKey(shownItems[rowIndex - 1]!) === wineKey;
                            const nextSame =
                              inGroup &&
                              rowIndex < shownItems.length - 1 &&
                              wineGroupKey(shownItems[rowIndex + 1]!) === wineKey;
                            const groupBottles = winePacks.reduce((sum, p) => sum + (p.totalBottles ?? 0), 0);
                            // Skip vintage in metadata if already in product name
                            const vintageStr = item.vintage ? String(item.vintage) : null;
                            const showVintage = vintageStr && !item.productName.includes(vintageStr);
                            const metadata = [item.producer, showVintage ? vintageStr : null, item.region]
                              .filter(Boolean)
                              .join(' \u00b7 ');
                            const missing = missingFor(item);

                            return (
                              <tr
                                key={item.id}
                                draggable={canDrag && !isReordering}
                                onDragStart={(e) => {
                                  e.dataTransfer.effectAllowed = 'move';
                                  setDragItemId(item.id);
                                }}
                                onDragOver={(e) => {
                                  if (!dragItemId) return;
                                  e.preventDefault();
                                  if (dragOverItemId !== item.id) setDragOverItemId(item.id);
                                }}
                                onDrop={(e) => {
                                  e.preventDefault();
                                  dropOn(item.id);
                                  setDragItemId(null);
                                  setDragOverItemId(null);
                                }}
                                onDragEnd={() => {
                                  setDragItemId(null);
                                  setDragOverItemId(null);
                                }}
                                className={`border-b ${nextSame ? 'border-transparent' : 'border-border-muted/50'} transition-colors hover:bg-fill-secondary/50 ${
                                  dragItemId === item.id ? 'opacity-40' : ''
                                } ${
                                  dragOverItemId === item.id && dragItemId !== item.id
                                    ? 'bg-fill-secondary shadow-[inset_0_2px_0_0_var(--color-text-primary)]'
                                    : ''
                                }`}
                              >
                                {/* Product — click to edit; the grip moves the line */}
                                <td className="relative min-w-[18rem] max-w-[38rem] py-1.5 pl-6 pr-4">
                                  {inGroup && (prevSame || nextSame) && (
                                    <span
                                      aria-hidden
                                      className={`absolute left-[1.15rem] w-0.5 rounded-full bg-text-primary/35 ${
                                        prevSame ? 'top-0' : 'top-3'
                                      } ${nextSame ? 'bottom-0' : 'bottom-3'}`}
                                    />
                                  )}
                                  {canDrag && (
                                    <span
                                      aria-hidden
                                      title="Drag to move this line"
                                      className="absolute left-1 top-1/2 -translate-y-1/2 cursor-grab text-text-muted/50 hover:text-text-primary active:cursor-grabbing"
                                    >
                                      <Icon icon={IconGripVertical} size="sm" />
                                    </span>
                                  )}
                                  <button
                                    onClick={() => openSheet(item)}
                                    className="group block w-full min-w-0 text-left"
                                  >
                                    {prevSame ? (
                                      <Typography
                                        variant="bodySm"
                                        colorRole="muted"
                                        className="leading-snug group-hover:text-text-primary transition-colors"
                                        title={item.productName}
                                      >
                                        ↳ Same wine, {item.bottlesPerCase ?? 12} × {(item.bottleSizeMl ?? 750) / 10}cl
                                      </Typography>
                                    ) : (
                                      <Typography
                                        variant="bodySm"
                                        className="truncate font-medium leading-snug group-hover:text-text-primary transition-colors"
                                        title={item.productName}
                                      >
                                        {(() => {
                                          const colour = item.lwin ? colourData?.byLwin7[item.lwin.split('-')[0] ?? ''] : undefined;
                                          return colour ? (
                                            <span
                                              aria-hidden
                                              title={WINE_COLOUR_LABELS[colour]}
                                              className={`mr-1.5 inline-block size-2 rounded-full align-middle ${WINE_COLOUR_DOT[colour]}`}
                                            />
                                          ) : null;
                                        })()}
                                        {item.productName}
                                      </Typography>
                                    )}
                                    {/* Everything about the line on one row, so a 200-line invoice stays scannable */}
                                    {(() => {
                                      const key = ownerKeyOf(item, shipment.partnerId);
                                      const held = item.notForSale ?? !!shipment.notForSale;
                                      const showOwner = multiOwner || !!key;
                                      const showHeld =
                                        held && (showOwner || item.notForSale != null || !!item.pickOnly);
                                      const zohoNote = zohoLineNote(item);
                                      const zohoShort =
                                        zohoNote === 'Added since the last Zoho sync'
                                          ? 'New since Zoho sync'
                                          : zohoNote === 'LWIN changed since the last Zoho sync'
                                            ? 'LWIN changed since sync'
                                            : zohoNote
                                              ? 'Zoho sync failed'
                                              : null;
                                      const hasAny =
                                        (inGroup && !prevSame) ||
                                        (!!metadata && !prevSame) ||
                                        showOwner ||
                                        showHeld ||
                                        missing.length > 0 ||
                                        !!zohoShort;
                                      if (!hasAny) return null;
                                      return (
                                        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs leading-tight">
                                          {showOwner && (
                                            <OwnerChip
                                              name={
                                                key
                                                  ? (item.overrideOwnerName ?? 'Other owner')
                                                  : (shipment.partner?.businessName ?? 'Shipment owner')
                                              }
                                              tone={ownerTones.get(key)}
                                              size="sm"
                                            />
                                          )}
                                          {showHeld && (
                                            <HeldChip
                                              size="sm"
                                              {...(item.pickOnly && { label: 'Reserved for orders' })}
                                            />
                                          )}
                                          {metadata && !prevSame && (
                                            <span className="min-w-0 truncate text-text-muted" title={metadata}>
                                              {metadata}
                                            </span>
                                          )}
                                          {inGroup && !prevSame && (
                                            <span className="whitespace-nowrap font-medium text-text-primary">
                                              {winePacks.length} pack sizes · {groupBottles} btl
                                            </span>
                                          )}
                                          {missing.length > 0 && (
                                            <span className="whitespace-nowrap text-text-warning">No {missing.join(', ')}</span>
                                          )}
                                          {zohoShort && (
                                            <span className="whitespace-nowrap text-text-warning" title={zohoNote ?? undefined}>
                                              {zohoShort}
                                            </span>
                                          )}
                                        </div>
                                      );
                                    })()}
                                  </button>
                                  {(() => {
                                    const packs = packsByWine.get(wineGroupKey(item)) ?? [];
                                    const gap = gapByItem.get(item.id);
                                    const others = packs.filter((p) => p.id !== item.id);
                                    // The wine's warning is said once, on its first line
                                    const isFirst = packs[0]?.id === item.id;
                                    // A line whose cases × pack is not its bottles is the usual culprit
                                    const packBottles = item.cases * (item.bottlesPerCase ?? 12);
                                    const selfMismatch =
                                      item.cases > 0 && item.totalBottles != null && packBottles !== item.totalBottles;

                                    if (!(gap && isFirst) && !(others.length > 0 && !prevSame && !nextSame) && !selfMismatch) {
                                      return null;
                                    }

                                    return (
                                      <div className="mt-0.5 flex flex-col gap-0.5">
                                        {others.length > 0 && !prevSame && !nextSame && (
                                          <Typography variant="bodyXs" colorRole="muted">
                                            Also{' '}
                                            {others.map((p) => `${p.cases} × ${p.bottlesPerCase ?? 12}`).join(', ')}{' '}
                                            on {others.length === 1 ? 'another line' : 'other lines'}
                                          </Typography>
                                        )}
                                        {selfMismatch && (
                                          <Typography variant="bodyXs" className="text-text-warning">
                                            {item.cases} × {item.bottlesPerCase ?? 12} is {packBottles} btl, but this
                                            line holds {item.totalBottles}
                                          </Typography>
                                        )}
                                        {gap && isFirst && (
                                          <Typography variant="bodyXs" className="text-text-warning">
                                            Document billed {gap.billed} btl, lines hold {gap.onLines}
                                          </Typography>
                                        )}
                                      </div>
                                    );
                                  })()}
                                </td>

                                {/* LWIN / SKU */}
                                <td className="py-1.5 pr-4">
                                  {/* A partial or junk code must not carry the
                                      tick: it is read as a wine identified,
                                      and the line is then received and picked
                                      against nothing. */}
                                  {isCompleteLwin(item.lwin) ? (
                                    <button
                                      onClick={() => openSheet(item)}
                                      className="group flex items-center gap-1.5"
                                      title={`LWIN: ${item.lwin} — Click to change`}
                                    >
                                      <Badge colorRole="success" size="xs">
                                        <Icon icon={IconCheck} size="sm" className="mr-0.5" />
                                        <span className="whitespace-nowrap font-mono">{item.lwin}</span>
                                      </Badge>
                                      <Icon
                                        icon={IconPencil}
                                        size="sm"
                                        className="text-text-muted opacity-0 transition-opacity group-hover:opacity-100"
                                      />
                                    </button>
                                  ) : (
                                    <div className="flex flex-col items-start gap-1">
                                      <button
                                        onClick={() => openSheet(item)}
                                        className="group flex items-center gap-1.5"
                                      >
                                        <Badge colorRole="warning" size="xs">
                                          Not mapped
                                        </Badge>
                                        <span className="flex items-center gap-0.5 text-xs text-text-primary opacity-0 transition-opacity group-hover:opacity-100">
                                          <Icon icon={IconSearch} size="sm" />
                                          Map
                                        </span>
                                      </button>
                                      {/*
                                        Why the matcher declined, and what it
                                        was choosing between. It knew both and
                                        reported neither, so "7 need a decision"
                                        meant searching 208k records by hand for
                                        wines it had already shortlisted.
                                      */}
                                      {(() => {
                                        const twin = twinFor(item);

                                        return twin ? (
                                          <button
                                            onClick={() =>
                                              updateItem({ itemId: item.id, lwin: twin.lwin18 })
                                            }
                                            disabled={isUpdatingItem}
                                            title={twin.lwin18}
                                            className="rounded border border-text-primary bg-text-primary/10 px-1.5 py-0.5 text-xs font-medium text-text-primary hover:bg-text-primary/20 disabled:opacity-50"
                                          >
                                            Same wine as {twin.from} — map it
                                            {twin.exact ? '' : ' (check)'}
                                          </button>
                                        ) : null;
                                      })()}
                                      {matchRows[item.id] ? (
                                        <div className="flex flex-col items-start gap-0.5">
                                          <Typography variant="bodyXs" colorRole="muted">
                                            {matchRows[item.id]?.verdict}
                                          </Typography>
                                          {matchRows[item.id]?.candidates.map((candidate) => (
                                            <button
                                              key={candidate.lwin18}
                                              onClick={() =>
                                                updateItem({
                                                  itemId: item.id,
                                                  lwin: candidate.lwin18,
                                                })
                                              }
                                              disabled={isUpdatingItem}
                                              title={`Map to ${candidate.displayName} — ${candidate.lwin18}`}
                                              className="max-w-[16rem] text-left text-xs text-text-primary hover:underline disabled:opacity-50"
                                            >
                                              ＋ {candidate.displayName}
                                              {candidate.detail ? (
                                                <span className="block truncate pl-3 text-text-muted">
                                                  {candidate.detail}
                                                </span>
                                              ) : null}
                                            </button>
                                          ))}
                                        </div>
                                      ) : null}
                                    </div>
                                  )}
                                </td>

                                {/* HS Code */}
                                <td className="py-1.5 pr-4">
                                  {item.hsCode ? (
                                    <button
                                      onClick={() => openSheet(item)}
                                      className="text-xs font-medium text-green-700 hover:text-text-primary transition-colors"
                                      title={item.hsCode}
                                    >
                                      {hsLabel(item.hsCode) ?? item.hsCode}
                                    </button>
                                  ) : (
                                    <button
                                      onClick={() => openSheet(item)}
                                      className="text-xs font-medium text-red-500 hover:text-text-primary transition-colors"
                                    >
                                      Missing
                                    </button>
                                  )}
                                </td>

                                {/* Pack */}
                                <td className="py-1.5 pr-4 text-center">
                                  {editingPackItemId === item.id ? (
                                    <div className="flex items-center gap-1 justify-center">
                                      <input
                                        type="number"
                                        value={editPack.bottlesPerCase}
                                        onChange={(e) =>
                                          setEditPack((p) => ({ ...p, bottlesPerCase: e.target.value }))
                                        }
                                        className="w-12 rounded border border-border-primary bg-fill-primary px-1.5 py-1 text-center text-xs"
                                        min={1}
                                      />
                                      <span className="text-xs text-text-muted">&times;</span>
                                      <input
                                        type="number"
                                        value={editPack.bottleSizeMl}
                                        onChange={(e) =>
                                          setEditPack((p) => ({ ...p, bottleSizeMl: e.target.value }))
                                        }
                                        className="w-16 rounded border border-border-primary bg-fill-primary px-1.5 py-1 text-center text-xs"
                                        min={1}
                                      />
                                      <span className="text-xs text-text-muted">ml</span>
                                      <button
                                        onClick={() => handleSavePack(item.id)}
                                        className="rounded p-0.5 text-green-600 hover:bg-green-50"
                                        disabled={isUpdatingItem}
                                      >
                                        <Icon icon={IconCheck} size="sm" />
                                      </button>
                                      <button
                                        onClick={() => setEditingPackItemId(null)}
                                        className="rounded p-0.5 text-text-muted hover:bg-fill-secondary"
                                      >
                                        <Icon icon={IconX} size="sm" />
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      onClick={() => {
                                        setEditingPackItemId(item.id);
                                        setEditPack({
                                          bottlesPerCase: String(item.bottlesPerCase || 12),
                                          bottleSizeMl: String(item.bottleSizeMl || 750),
                                        });
                                      }}
                                      className="inline-flex items-center whitespace-nowrap rounded-md border border-border-muted bg-fill-secondary/50 px-2 py-0.5 text-xs font-medium transition-colors hover:border-text-primary hover:bg-text-primary/5"
                                      title="Click to edit pack size"
                                    >
                                      {item.bottlesPerCase || 12} &times; {(item.bottleSizeMl || 750) / 10}cl
                                    </button>
                                  )}
                                </td>

                                {/* Cases */}
                                <td className="py-1.5 pr-4 text-right tabular-nums">
                                  <button onClick={() => openSheet(item)} className="hover:text-text-primary transition-colors">
                                    {item.cases}
                                  </button>
                                </td>

                                {/* Bottles */}
                                <td className="py-1.5 pr-4 text-right tabular-nums">
                                  {item.totalBottles ?? '-'}
                                </td>

                                {/* Cost/Btl */}
                                <td className="py-1.5 pr-4 text-right tabular-nums">
                                  <button onClick={() => openSheet(item)} className="hover:text-text-primary transition-colors">
                                    {item.productCostPerBottle
                                      ? `$${item.productCostPerBottle.toFixed(2)}`
                                      : '-'}
                                  </button>
                                </td>

                                {/* Landed/Btl — shown once anything is costed */}
                                {hasLanded && (
                                  <td className="py-1.5 pr-4 text-right tabular-nums">
                                    {item.landedCostPerBottle
                                      ? `$${item.landedCostPerBottle.toFixed(2)}`
                                      : '-'}
                                  </td>
                                )}

                                {/* Margin — shown once anything has one */}
                                {hasMargin && (
                                <td className="py-1.5 pr-4 text-right tabular-nums">
                                  {item.marginPercent !== null && item.marginPercent !== undefined ? (
                                    <span
                                      className={
                                        item.marginPercent >= 0 ? 'text-green-600' : 'text-red-600'
                                      }
                                    >
                                      {item.marginPercent.toFixed(0)}%
                                    </span>
                                  ) : (
                                    '-'
                                  )}
                                </td>
                                )}

                                {/* Delete */}
                                <td className="py-1.5 pr-6">
                                  {pendingRemoveItemId === item.id ? (
                                    <InlineConfirm
                                      message="Remove?"
                                      confirmLabel="Remove"
                                      danger
                                      onConfirm={() => {
                                        removeItem({ itemId: item.id });
                                        setPendingRemoveItemId(null);
                                      }}
                                      onCancel={() => setPendingRemoveItemId(null)}
                                    />
                                  ) : (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => setSplitItemId(item.id)}
                                        aria-label={`Duplicate ${item.productName}`}
                                        title="Duplicate line, then change the pack (e.g. the 1 × 3 of 7x6 + 1x3)"
                                        className="rounded-md p-1 text-text-muted transition-colors hover:bg-fill-secondary hover:text-text-primary"
                                      >
                                        <Icon icon={IconCopy} size="sm" />
                                      </button>
                                      <span aria-hidden className="mx-1 h-4 w-px bg-border-muted" />
                                      <button
                                        type="button"
                                        onClick={() => setPendingRemoveItemId(item.id)}
                                        aria-label={`Remove ${item.productName}`}
                                        title="Remove line"
                                        className="rounded-md p-1 text-text-muted/60 transition-colors hover:bg-fill-danger/10 hover:text-text-danger"
                                      >
                                        <Icon icon={IconTrash} size="sm" />
                                      </button>
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        {/* Summary Footer */}
                        <tfoot className="sticky bottom-0 z-10 bg-surface-primary shadow-[inset_0_1px_0_0_var(--color-border-muted)]">
                          <tr className="text-xs font-medium text-text-muted">
                            <td className="pb-1 pl-6 pr-4 pt-3">
                              {totalItems} item{totalItems !== 1 ? 's' : ''}
                            </td>
                            <td className="pb-1 pr-4 pt-3" colSpan={2}></td>
                            <td className="pb-1 pr-4 pt-3"></td>
                            <td className="pb-1 pr-4 pt-3 text-right tabular-nums font-semibold text-text-primary">
                              {totalCases}
                            </td>
                            <td className="pb-1 pr-4 pt-3 text-right tabular-nums font-semibold text-text-primary">
                              {totalBottles}
                            </td>
                            <td className="pb-1 pr-4 pt-3 text-right tabular-nums font-semibold text-text-primary">
                              {totalGoodsValue > 0
                                ? `$${totalGoodsValue.toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}`
                                : ''}
                            </td>
                            <td className="pb-1 pr-4 pt-3" colSpan={1 + (hasLanded ? 1 : 0) + (hasMargin ? 1 : 0)}></td>
                          </tr>
                          {casesDiffer || bottlesDiffer || pricedItems < totalItems ? (
                            <tr className="text-xs text-text-warning">
                              <td className="pb-3 pl-6 pr-4" colSpan={10}>
                                {[
                                  casesDiffer
                                    ? `header says ${shipment.totalCases} cases, lines total ${totalCases}`
                                    : null,
                                  bottlesDiffer
                                    ? `header says ${shipment.totalBottles} bottles, lines total ${totalBottles}`
                                    : null,
                                  pricedItems < totalItems
                                    ? `${totalItems - pricedItems} line${totalItems - pricedItems === 1 ? '' : 's'} with no price, so the value above is understated`
                                    : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </td>
                            </tr>
                          ) : null}
                        </tfoot>
                      </table>
                    </div>
                    <MobileCardList>
                      {shownItems.map((item) => {
                        const missing = missingFor(item);
                        const money = (n: number | null | undefined) => (n ? `$${n.toFixed(2)}` : '—');
                        return (
                          <MobileCard
                            key={item.id}
                            title={item.productName}
                            onClick={() => openSheet(item)}
                            aside={
                              <span className="text-xs text-text-muted tabular-nums">
                                {item.cases} cs · {item.totalBottles ?? '—'} btl
                              </span>
                            }
                            meta={[item.producer, item.vintage && !item.productName.includes(String(item.vintage)) ? item.vintage : null, item.lwin ?? 'No LWIN'].filter(Boolean).join(' · ')}
                            fields={[
                              { label: 'Cost / btl', value: money(item.productCostPerBottle) },
                              { label: 'Landed / btl', value: money(item.landedCostPerBottle) },
                              { label: 'HS', value: item.hsCode ? (hsLabel(item.hsCode) ?? item.hsCode) : <span className="text-red-600">Missing</span> },
                              {
                                label: 'Margin',
                                value:
                                  item.marginPercent !== null && item.marginPercent !== undefined ? (
                                    <span className={item.marginPercent >= 0 ? 'text-green-600' : 'text-red-600'}>
                                      {item.marginPercent.toFixed(0)}%
                                    </span>
                                  ) : (
                                    '—'
                                  ),
                              },
                            ]}
                          >
                            {missing.length > 0 && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                Missing {missing.join(', ')}
                              </span>
                            )}
                            {zohoLineNote(item) && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                {zohoLineNote(item)}
                              </span>
                            )}
                          </MobileCard>
                        );
                      })}
                    </MobileCardList>
                    </>
                  )}
                </CardContent>
              </Card>

              <SplitPackDialog
                item={items.find((i) => i.id === splitItemId) ?? null}
                {...(() => {
                  const source = items.find((i) => i.id === splitItemId);
                  if (!source) return {};
                  const wine = wineGroupKey(source);
                  const siblings = items.filter((i) => i.id !== source.id && wineGroupKey(i) === wine);
                  const billedLines = [source, ...siblings].filter(
                    (i) => i.sourceTotal && i.sourceUnitPrice && i.sourceUnitPrice > 0,
                  );
                  return {
                    otherBottles: siblings.reduce((sum, i) => sum + (i.totalBottles ?? 0), 0),
                    billedForWine: billedLines.length
                      ? Math.round(
                          billedLines.reduce((sum, i) => sum + (i.sourceTotal ?? 0) / (i.sourceUnitPrice ?? 1), 0),
                        )
                      : null,
                  };
                })()}
                onClose={() => setSplitItemId(null)}
                onSaved={() => void refetch()}
              />

              {/* Item Editor Sheet */}
              <Sheet open={!!lwinSheetItem} onOpenChange={(open) => { if (!open) setSheetItemId(null); }}>
                {/*
                  Three bands, not one scrolling column.

                  Making the whole panel the scroll box and pinning the save
                  button inside it left the details disclosure trapped under
                  that button with nothing able to scroll past it. The header
                  and the footer hold their own ground, and only the middle
                  moves.
                */}
                <SheetContent
                  side="right"
                  className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-lg"
                >
                  <div className="shrink-0 px-6 pt-6">
                  {/* The wine, not "Item" — it is what the whole panel is about */}
                  <SheetTitle className="mb-1">
                    {lwinSheetItem?.productName ?? 'Edit Item'}
                  </SheetTitle>
                  <SheetDescription className="mb-4 text-sm text-text-muted">
                    {lwinSheetItem
                      ? [
                          lwinSheetItem.vintage ?? 'NV',
                          `${lwinSheetItem.bottlesPerCase} × ${lwinSheetItem.bottleSizeMl}ml`,
                          lwinSheetItem.lwin ? 'mapped' : 'not yet mapped',
                        ].join(' · ')
                      : 'Update product details and LWIN mapping'}
                  </SheetDescription>
                  </div>

                  {lwinSheetItem && (
                    <div className="flex-1 space-y-5 overflow-y-auto px-6 pb-4">
                      {/*
                        Mapping first, because it is why this sheet is open.

                        The LWIN panel sat below nine fields of product detail,
                        so every line meant scrolling down to search and back up
                        to save — on a fourteen-line invoice that is twenty-eight
                        scrolls to do one job. The details have not gone
                        anywhere; they are simply no longer in the way.
                      */}
                      {/* LWIN Mapping */}
                      <div>
                        <Typography variant="bodySm" className="font-medium mb-3">
                          LWIN Mapping
                        </Typography>
                        {(sheetForm.lwin || lwinSheetItem.lwin) && (
                          <div className="mb-3 rounded-lg bg-green-50 p-2 dark:bg-green-900/20">
                            <Typography variant="bodyXs" className="font-mono text-green-700 dark:text-green-400">
                              {sheetForm.lwin && sheetForm.lwin !== lwinSheetItem.lwin
                                ? `New: ${sheetForm.lwin}`
                                : `Current: ${lwinSheetItem.lwin}`}
                            </Typography>
                          </div>
                        )}
                        <LwinLookup
                          // Remounted per line: the vintage, pack and bottle
                          // size are seeded from props on first render only,
                          // so without this the panel keeps the previous
                          // line's pack while showing the new line's name.
                          key={lwinSheetItem.id}
                          productName={lwinSheetItem.productName}
                          defaultCaseSize={lwinSheetItem.bottlesPerCase || 12}
                          defaultBottleSize={lwinSheetItem.bottleSizeMl || 750}
                          defaultVintage={lwinSheetItem.vintage ?? undefined}
                          onSelect={(result) => handleLwinSelect(lwinSheetItem.id, result)}
                          disabled={isUpdatingItem}
                        />
                        {lwinSheetItem.supplierSku && !lwinSheetItem.lwin && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="mt-3 w-full"
                            onClick={() => handleUseSupplierSku(lwinSheetItem.id, lwinSheetItem.supplierSku!)}
                            disabled={isUpdatingItem}
                          >
                            Use SKU: {lwinSheetItem.supplierSku}
                          </Button>
                        )}
                      </div>
                      {/*
                        Open when the line is already mapped: the mapping is
                        then settled and the details are what is left to do.
                      */}
                      <details
                        open={detailsOpen}
                        onToggle={(event) =>
                          setDetailsOpen(event.currentTarget.open)
                        }
                        className="border-t border-border-muted pt-4"
                      >
                        <summary className="cursor-pointer list-none text-sm font-medium text-text-primary marker:content-['']">
                          Product details
                          <span className="ml-2 text-xs font-normal text-text-muted">
                            name, pack, HS code, cost, owner
                          </span>
                        </summary>
                        <div className="pt-3">
                      <div className="space-y-3">
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-text-muted">Product Name</label>
                          <Input
                            value={sheetForm.productName}
                            onChange={(e) => setSheetForm((f) => ({ ...f, productName: e.target.value }))}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-text-muted">Producer</label>
                            <Input
                              value={sheetForm.producer}
                              onChange={(e) => setSheetForm((f) => ({ ...f, producer: e.target.value }))}
                              placeholder="e.g. Chateau Margaux"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-text-muted">Vintage</label>
                            <Input
                              type="number"
                              value={sheetForm.vintage}
                              onChange={(e) => setSheetForm((f) => ({ ...f, vintage: e.target.value }))}
                              placeholder="NV"
                            />
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-text-muted">Region</label>
                            <Input
                              value={sheetForm.region}
                              onChange={(e) => setSheetForm((f) => ({ ...f, region: e.target.value }))}
                              placeholder="e.g. Bordeaux"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-text-muted">Country</label>
                            <Input
                              value={sheetForm.countryOfOrigin}
                              onChange={(e) => setSheetForm((f) => ({ ...f, countryOfOrigin: e.target.value }))}
                              placeholder="e.g. France"
                            />
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-text-muted">HS Code</label>
                          <select
                            value={sheetForm.hsCode}
                            onChange={(e) => setSheetForm((f) => ({ ...f, hsCode: e.target.value }))}
                            className="w-full rounded-lg border border-border-primary bg-fill-primary px-3 py-2 text-sm focus:border-text-primary focus:outline-none focus:ring-2 focus:ring-text-primary/20"
                          >
                            <option value="">Not set</option>
                            {hsOptionsFor(sheetForm.hsCode).map((hs) => (
                              <option key={hs.value} value={hs.value}>
                                {hs.value} — {hs.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-text-muted">Cases</label>
                            {/*
                              Zero is a real answer. Bottles billed loose out
                              of a pack travel in a mixed carton and have no
                              case of their own, so a minimum of one made every
                              such line unsaveable — the browser blocked the
                              form on a figure the importer had put there.
                            */}
                            <Input
                              type="number"
                              value={sheetForm.cases}
                              onChange={(e) => setSheetForm((f) => ({ ...f, cases: e.target.value }))}
                              min={0}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-text-muted">Btl/Case</label>
                            <Input
                              type="number"
                              value={sheetForm.bottlesPerCase}
                              onChange={(e) => setSheetForm((f) => ({ ...f, bottlesPerCase: e.target.value }))}
                              min={1}
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-xs font-medium text-text-muted">Bottle Size</label>
                            <select
                              value={sheetForm.bottleSizeMl}
                              onChange={(e) => setSheetForm((f) => ({ ...f, bottleSizeMl: e.target.value }))}
                              className="w-full rounded-lg border border-border-primary bg-fill-primary px-3 py-2 text-sm focus:border-text-primary focus:outline-none focus:ring-2 focus:ring-text-primary/20"
                            >
                              <option value="375">375ml</option>
                              <option value="500">500ml</option>
                              <option value="700">700ml</option>
                              <option value="750">750ml</option>
                              <option value="1000">1L</option>
                              <option value="1500">1.5L</option>
                              <option value="3000">3L</option>
                            </select>
                          </div>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-text-muted">Cost/Bottle (USD)</label>
                          <Input
                            type="number"
                            step="0.01"
                            value={sheetForm.productCostPerBottle}
                            onChange={(e) => setSheetForm((f) => ({ ...f, productCostPerBottle: e.target.value }))}
                            placeholder="0.00"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-text-muted">Owner</label>
                          <select
                            value={sheetForm.overrideOwnerId ?? ''}
                            onChange={(e) => {
                              const selectedId = e.target.value || null;
                              const selectedPartner = partnersList?.find((p) => p.id === selectedId);
                              setSheetForm((f) => ({
                                ...f,
                                overrideOwnerId: selectedId,
                                overrideOwnerName: selectedPartner?.name ?? null,
                              }));
                            }}
                            className="w-full rounded-lg border border-border-primary bg-fill-primary px-3 py-2 text-sm focus:border-text-primary focus:outline-none focus:ring-2 focus:ring-text-primary/20"
                          >
                            <option value="">
                              {shipment.partner?.businessName
                                ? `${shipment.partner.businessName} (shipment default)`
                                : 'Inherit from shipment'}
                            </option>
                            {partnersList?.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-medium text-text-muted">
                            Availability
                          </label>
                          <select
                            value={
                              sheetForm.notForSale === null
                                ? ''
                                : sheetForm.notForSale
                                  ? sheetForm.pickOnly
                                    ? 'reserved'
                                    : 'held'
                                  : 'sale'
                            }
                            onChange={(event) =>
                              setSheetForm((f) => ({
                                ...f,
                                notForSale:
                                  event.target.value === ''
                                    ? null
                                    : event.target.value !== 'sale',
                                pickOnly: event.target.value === 'reserved',
                              }))
                            }
                            className="w-full rounded-lg border border-border-primary bg-fill-primary px-3 py-2 text-sm focus:border-text-primary focus:outline-none focus:ring-2 focus:ring-text-primary/20"
                          >
                            <option value="">
                              {shipment.notForSale
                                ? 'Held for owner (shipment default)'
                                : 'For sale (shipment default)'}
                            </option>
                            <option value="sale">For sale</option>
                            <option value="held">Held for owner — never listed</option>
                            <option value="reserved">
                              Reserved for orders — never listed, can be picked
                            </option>
                          </select>
                        </div>
                      </div>

                        </div>
                      </details>

                    </div>
                  )}

                  {/* Save sits outside the scroll, so it is always in reach */}
                  {lwinSheetItem && (
                    <div className="border-border-muted bg-surface-primary shrink-0 border-t px-6 py-4">
                      <Button className="w-full" onClick={handleSaveSheet} disabled={isUpdatingItem}>
                        <ButtonContent iconLeft={isUpdatingItem ? IconLoader2 : IconCheck}>
                          {isUpdatingItem ? 'Saving...' : 'Save Changes'}
                        </ButtonContent>
                      </Button>
                    </div>
                  )}
                </SheetContent>
              </Sheet>
            </div>
          );
        })()}

        {activeTab === 'documents' && (
          <Card>
            <CardContent className="p-6">
              <Typography variant="headingSm" className="mb-4">
                Documents
              </Typography>
              {(shipment.groupDocuments?.length ?? 0) > 0 && (
                <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/40 p-3">
                  <Typography variant="labelSm" className="mb-2 block">
                    Shared from consolidation group
                  </Typography>
                  <div className="divide-y divide-blue-100">
                    {shipment.groupDocuments.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-3 py-1.5">
                        <a
                          href={fileHref(d.fileUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-w-0 truncate text-sm text-text-primary hover:underline"
                        >
                          &#x1F4C4; {d.fileName}
                        </a>
                        <Typography variant="bodyXs" colorRole="muted" className="capitalize">
                          {d.documentType.replace(/_/g, ' ')}
                        </Typography>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <LogisticsDocumentUpload
                shipmentId={shipmentId}
                documents={shipment.documents ?? []}
                onUploadComplete={() => void refetch()}
                // New invoice lines are matched to LWINs straight away: Wine Labs first, our register behind it
                onItemsImported={() => {
                  matchRound.current = 0;
                  autoMatchLwins({ shipmentId, dryRun: false });
                }}
              />
              {/*
                The note a supplier asks for once their pallet has landed. Built
                from the shipment's own lines, so it says what we actually
                booked in rather than what the paperwork claimed.
              */}
              <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-border-primary pt-4">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSupplierAddress(shipment.supplierAddress ?? '');
                    setIsSignOpen(true);
                  }}
                  disabled={isGeneratingDN || !(shipment.items ?? []).length}
                  title="Create a delivery note confirming this consignment reached the warehouse"
                >
                  {isGeneratingDN ? 'Generating...' : 'Generate delivery note'}
                </Button>
                <Typography variant="bodySm" colorRole="muted">
                  Confirms to the supplier that the consignment arrived, and files a copy here.
                </Typography>
              </div>
            </CardContent>
          </Card>
        )}

        {activeTab === 'costs' && (
          <div className="space-y-6">
            {/* Vendor Bills */}
            <Card>
              <CardContent className="p-6">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <Typography variant="headingSm">Vendor Bills</Typography>
                  <Button variant="outline" size="sm" onClick={() => setActiveTab('documents')}>
                    <ButtonContent iconLeft={IconUpload}>Upload in Documents</ButtonContent>
                  </Button>
                </div>
                {(() => {
                  const bills = (shipment.documents ?? []).filter((d) =>
                    VENDOR_BILL_TYPES.includes(d.documentType),
                  );

                  if (bills.length === 0) {
                    return (
                      <Typography variant="bodySm" colorRole="muted">
                        No bills on file. Upload invoices on the Documents tab and they will be listed here.
                      </Typography>
                    );
                  }

                  return (
                    <div className="divide-y divide-border-muted">
                      {bills.map((d) => (
                        <div key={d.id} className="flex items-center justify-between gap-3 py-2">
                          <a
                            href={fileHref(d.fileUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-w-0 truncate text-sm text-text-primary hover:underline"
                          >
                            {d.fileName}
                          </a>
                          <span className="shrink-0 rounded-full bg-fill-muted px-2 py-0.5 text-xs capitalize text-text-muted">
                            {d.documentType === 'other' && d.notes ? d.notes : d.documentType.replace(/_/g, ' ')}
                          </span>
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </CardContent>
            </Card>

            {/* Cost Breakdown */}
            <Card>
              <CardContent className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <Typography variant="headingSm">Cost Breakdown</Typography>
                  {shipment.groupId ? (
                    <Link
                      href={`/platform/admin/logistics/groups/${shipment.groupId}`}
                      className="text-sm font-medium text-text-primary hover:underline"
                    >
                      Managed by group →
                    </Link>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => extractInvoice({ shipmentId })}
                        disabled={
                          isExtracting ||
                          !(shipment.documents ?? []).some((d) => COST_DOCUMENT_TYPES.test(d.documentType))
                        }
                        title={
                          (shipment.documents ?? []).some((d) => COST_DOCUMENT_TYPES.test(d.documentType))
                            ? 'Read the uploaded invoice and fill the cost fields automatically'
                            : 'Upload a freight, clearance or delivery invoice in Documents first'
                        }
                      >
                        <ButtonContent iconLeft={isExtracting ? IconLoader2 : IconWand}>
                          {isExtracting ? 'Reading…' : 'Extract from invoice'}
                        </ButtonContent>
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => calculateLandedCost({ shipmentId })}
                        disabled={isCalculating || !shipment.items?.length}
                      >
                        <ButtonContent iconLeft={isCalculating ? IconLoader2 : IconCalculator}>
                          {isCalculating ? 'Calculating...' : 'Calculate Landed Cost'}
                        </ButtonContent>
                      </Button>
                    </div>
                  )}
                </div>
                {shipment.groupId && (
                  <div className="mb-4 rounded-lg border border-blue-100 bg-blue-50/50 px-3 py-2">
                    <Typography variant="bodyXs" colorRole="muted">
                      This shipment is in a consolidation group — its freight &amp; logistics are
                      allocated at the group level so shared costs aren&apos;t counted more than
                      once. Don&apos;t calculate here or you&apos;ll overwrite the group&apos;s
                      allocation with this shipment&apos;s own (empty) costs.
                    </Typography>
                  </div>
                )}
                {shipment.groupId ? (
                  (() => {
                    const gItems = shipment.items ?? [];
                    const bof = (i: {
                      totalBottles: number | null;
                      cases: number;
                      bottlesPerCase: number | null;
                    }) => i.totalBottles ?? i.cases * (i.bottlesPerCase ?? 12);
                    const gGoods = gItems.reduce(
                      (s, i) => s + bof(i) * (i.productCostPerBottle ?? 0),
                      0,
                    );
                    const gFreight = gItems.reduce((s, i) => s + (i.freightAllocated ?? 0), 0);
                    const gLanded = gItems.reduce((s, i) => s + (i.landedCostTotal ?? 0), 0);
                    const gBottles = gItems.reduce((s, i) => s + bof(i), 0);
                    const g75cl = gItems.reduce(
                      (s, i) => s + bof(i) * ((i.bottleSizeMl ?? 750) / 750),
                      0,
                    );
                    return (
                      <>
                        <dl className="space-y-2">
                          <div className="flex items-center justify-between">
                            <dt className="text-text-muted">Goods (product) cost</dt>
                            <dd className="tabular-nums">
                              {gGoods ? formatPrice(gGoods, 'USD') : '-'}
                            </dd>
                          </div>
                          <div className="flex items-center justify-between">
                            <dt className="text-text-muted">
                              Freight &amp; logistics (allocated from group)
                            </dt>
                            <dd className="tabular-nums">
                              {gFreight ? formatPrice(gFreight, 'USD') : '-'}
                            </dd>
                          </div>
                        </dl>
                        <div className="mt-6 border-t border-border-muted pt-4">
                          <div className="flex items-center justify-between">
                            <Typography variant="headingSm">Total Landed Cost</Typography>
                            <Typography variant="headingMd">
                              {gLanded ? formatPrice(gLanded, 'USD') : '-'}
                            </Typography>
                          </div>
                          {gBottles ? (
                            <div className="mt-2 flex items-center justify-between">
                              <Typography variant="bodySm" colorRole="muted">
                                Freight / 75cl btl ({gBottles} bottles)
                              </Typography>
                              <Typography variant="headingSm" className="text-text-primary">
                                {formatPrice(g75cl ? gFreight / g75cl : 0, 'USD')}
                              </Typography>
                            </div>
                          ) : null}
                        </div>
                      </>
                    );
                  })()
                ) : (
                  <>
                {/* Cost ledger — line-by-line invoice charges, grouped by document */}
                <div className="mb-6">
                  <Typography variant="labelSm" className="mb-2 block">
                    Cost ledger
                  </Typography>
                  {(shipment.costLines?.length ?? 0) > 0 && (
                    <div className="mb-3 space-y-3">
                      {(() => {
                        const lines = shipment.costLines ?? [];
                        const byDoc = new Map<string, typeof lines>();
                        for (const l of lines) {
                          const key = l.invoiceRef || l.vendor || l.sourceDocument || 'Manual entry';
                          const arr = byDoc.get(key) ?? [];
                          arr.push(l);
                          byDoc.set(key, arr);
                        }
                        return Array.from(byDoc.entries()).map(([doc, dLines], gi) => {
                          const subtotal = dLines.reduce((s, l) => s + l.amountUsd, 0);
                          const cur = dLines[0]?.currency ?? 'USD';
                          const fx = dLines[0]?.fxToUsd;
                          const vendor = dLines[0]?.vendor;
                          const tint = LEDGER_TINTS[gi % LEDGER_TINTS.length] ?? LEDGER_TINTS[0];
                          return (
                            <div
                              key={doc}
                              className={`overflow-hidden rounded-lg border border-l-4 ${tint.card} ${tint.accent}`}
                            >
                              <div className="flex items-center justify-between gap-3 px-3 py-2">
                                <div className="flex min-w-0 items-center gap-2">
                                  <span
                                    className={`mt-1 h-2 w-2 shrink-0 self-start rounded-full ${tint.dot}`}
                                  />
                                  <div className="min-w-0">
                                    <Typography variant="labelSm" className="truncate">
                                      {vendor || doc}
                                    </Typography>
                                    <div className="flex items-center gap-1.5 text-[11px] text-text-muted">
                                      <span className="truncate font-mono">{doc}</span>
                                      {cur !== 'USD' && (
                                        <span className="shrink-0">
                                          · {cur} @ {fx}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                </div>
                                <div className="shrink-0 text-right">
                                  <Typography variant="labelSm" className="tabular-nums">
                                    {formatPrice(subtotal, 'USD')}
                                  </Typography>
                                  <Typography variant="bodyXs" colorRole="muted">
                                    {dLines.length} {dLines.length === 1 ? 'line' : 'lines'}
                                  </Typography>
                                </div>
                              </div>
                              <div className="divide-y divide-border-muted/60 border-t border-border-muted/50 bg-background-primary/40 px-3">
                                {dLines.map((l) => (
                                  <div
                                    key={l.id}
                                    className="flex items-center justify-between gap-3 py-1.5"
                                  >
                                    <div className="min-w-0">
                                      <Typography variant="bodySm" className="truncate">
                                        <span className="capitalize">{catLabel(l.category)}</span>
                                        {l.description ? ` · ${l.description}` : ''}
                                      </Typography>
                                      <Typography variant="bodyXs" colorRole="muted">
                                        {l.currency} {l.amount.toLocaleString()}
                                        {l.currency !== 'USD' ? ` @ ${l.fxToUsd}` : ''}
                                      </Typography>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <Typography variant="labelSm">
                                        {formatPrice(l.amountUsd, 'USD')}
                                      </Typography>
                                      {pendingDeleteCostLineId === l.id ? (
                                        <InlineConfirm
                                          message="Delete this line?"
                                          confirmLabel="Delete"
                                          danger
                                          onConfirm={() => {
                                            delCostLine({ id: l.id });
                                            setPendingDeleteCostLineId(null);
                                          }}
                                          onCancel={() => setPendingDeleteCostLineId(null)}
                                        />
                                      ) : (
                                        <button
                                          type="button"
                                          onClick={() => setPendingDeleteCostLineId(l.id)}
                                          aria-label="Delete cost line"
                                          className="text-text-muted hover:text-red-500"
                                        >
                                          <IconTrash className="h-3.5 w-3.5" />
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  )}
                  <div className="flex flex-wrap items-end gap-2 border-t border-border-muted pt-3">
                    <select
                      value={newLine.category}
                      onChange={(e) =>
                        setNewLine((l) => ({ ...l, category: e.target.value as ShipCostCategory }))
                      }
                      className={`${ledgerSelectCls} capitalize`}
                    >
                      {SHIP_COST_CATEGORIES.map((c) => (
                        <option key={c} value={c} className="capitalize">
                          {catLabel(c)}
                        </option>
                      ))}
                    </select>
                    <Input
                      placeholder="Description"
                      value={newLine.description}
                      onChange={(e) => setNewLine((l) => ({ ...l, description: e.target.value }))}
                      className="min-w-[140px] flex-1"
                    />
                    <input
                      type="number"
                      placeholder="Amount"
                      value={newLine.amount}
                      onChange={(e) => setNewLine((l) => ({ ...l, amount: e.target.value }))}
                      className={`${ledgerSelectCls} w-24 text-right`}
                    />
                    <select
                      value={newLine.currency}
                      onChange={(e) => setNewLine((l) => ({ ...l, currency: e.target.value }))}
                      className={ledgerSelectCls}
                    >
                      {['USD', 'GBP', 'EUR', 'AED', 'DKK'].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      placeholder="FX→USD"
                      value={newLine.fxToUsd}
                      onChange={(e) => setNewLine((l) => ({ ...l, fxToUsd: e.target.value }))}
                      title="FX rate to USD"
                      className={`${ledgerSelectCls} w-20 text-right`}
                    />
                    <Button
                      size="sm"
                      onClick={() => {
                        const amt = Number(newLine.amount);
                        if (!amt) return;
                        addCostLine({
                          shipmentId,
                          category: newLine.category,
                          description: newLine.description.trim() || null,
                          amount: amt,
                          currency: newLine.currency,
                          fxToUsd: Number(newLine.fxToUsd) || 1,
                        });
                      }}
                      disabled={!newLine.amount || isAddingLine}
                    >
                      <ButtonContent iconLeft={isAddingLine ? IconLoader2 : IconPlus}>Add</ButtonContent>
                    </Button>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {[
                    [
                      { label: 'Freight', field: 'freightCostUsd' },
                      { label: 'Insurance', field: 'insuranceCostUsd' },
                      { label: 'Origin Handling', field: 'originHandlingUsd' },
                      { label: 'Destination Handling', field: 'destinationHandlingUsd' },
                    ],
                    [
                      { label: 'Customs Clearance', field: 'customsClearanceUsd' },
                      { label: 'Gov Fees', field: 'govFeesUsd' },
                      { label: 'Delivery', field: 'deliveryCostUsd' },
                      { label: 'Other', field: 'otherCostsUsd' },
                    ],
                  ].map((group, gi) => (
                    <dl key={gi} className="space-y-2">
                      {group.map(({ label, field }) => {
                        const value = (shipment as Record<string, unknown>)[field] as number | null;

                        return (
                          <div key={field} className="flex justify-between items-center">
                            <dt className="text-text-muted">{label}</dt>
                            <dd>
                              {editingCostField === field ? (
                                <form
                                  className="flex items-center gap-1"
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const parsed = parseFloat(editedCostValue);
                                    const val = isNaN(parsed) ? 0 : parsed;
                                    if (val !== (value ?? 0)) {
                                      updateShipment({ id: shipmentId, [field]: val });
                                    }
                                    setEditingCostField(null);
                                    setEditedCostValue('');
                                  }}
                                >
                                  <div className="relative">
                                    <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-text-muted">$</span>
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      value={editedCostValue}
                                      onChange={(e) => setEditedCostValue(e.target.value)}
                                      className="h-7 w-28 pl-5 text-right font-mono text-sm"
                                      autoFocus
                                      onKeyDown={(e) => {
                                        if (e.key === 'Escape') {
                                          setEditingCostField(null);
                                          setEditedCostValue('');
                                        }
                                      }}
                                    />
                                  </div>
                                  <Button type="submit" variant="ghost" size="sm" disabled={isUpdatingShipment}>
                                    <Icon icon={IconCheck} size="sm" />
                                  </Button>
                                </form>
                              ) : (
                                <button
                                  type="button"
                                  className="cursor-pointer tabular-nums hover:text-text-primary transition-colors"
                                  onClick={() => {
                                    setEditingCostField(field);
                                    setEditedCostValue(value ? String(value) : '');
                                  }}
                                >
                                  {value ? formatPrice(value, 'USD') : '-'}
                                </button>
                              )}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  ))}
                </div>
                {/* Full breakdown — goods vs logistics, per 75cl / case / kg */}
                {(() => {
                  const sItems = shipment.items ?? [];
                  const bof = (i: {
                    totalBottles: number | null;
                    cases: number;
                    bottlesPerCase: number | null;
                  }) => i.totalBottles ?? i.cases * (i.bottlesPerCase ?? 12);
                  const goods = sItems.reduce((s, i) => s + bof(i) * (i.productCostPerBottle ?? 0), 0);
                  const logistics =
                    (shipment.freightCostUsd ?? 0) +
                    (shipment.insuranceCostUsd ?? 0) +
                    (shipment.originHandlingUsd ?? 0) +
                    (shipment.destinationHandlingUsd ?? 0) +
                    (shipment.customsClearanceUsd ?? 0) +
                    (shipment.govFeesUsd ?? 0) +
                    (shipment.deliveryCostUsd ?? 0) +
                    (shipment.otherCostsUsd ?? 0);
                  const eq75 = sItems.reduce(
                    (s, i) => s + bof(i) * ((i.bottleSizeMl ?? 750) / 750),
                    0,
                  );
                  const cases = sItems.reduce((s, i) => s + (i.cases ?? 0), 0);
                  const kg = shipment.totalWeightKg ?? 0;
                  const tiles = [
                    { v: formatPrice(goods, 'USD'), label: 'Goods (product) cost' },
                    { v: formatPrice(logistics, 'USD'), label: 'Logistics (freight etc.)' },
                    { v: formatPrice(goods + logistics, 'USD'), label: 'Total landed cost' },
                    {
                      v: eq75 && logistics ? formatPrice(logistics / eq75, 'USD') : '—',
                      label: 'Logistics / 75cl btl',
                    },
                    {
                      v: cases && logistics ? formatPrice(logistics / cases, 'USD') : '—',
                      label: 'Logistics / case',
                    },
                    {
                      v: kg && logistics ? `${formatPrice(logistics / kg, 'USD')}/kg` : '—',
                      label: 'Logistics / kg',
                    },
                  ];
                  return (
                    <div className="mt-6 flex flex-row flex-wrap items-center justify-around gap-4 border-t border-border-muted pt-6 text-center">
                      {tiles.map((t) => (
                        <div key={t.label}>
                          <Typography variant="headingSm">{t.v}</Typography>
                          <Typography variant="bodyXs" colorRole="muted">
                            {t.label}
                          </Typography>
                        </div>
                      ))}
                    </div>
                  );
                })()}
                  </>
                )}
              </CardContent>
            </Card>
          </div>
        )}
      </div>

      {/*
        Sign at hand-over rather than printing the note and scanning it back.
        Signing is optional: leaving it blank still produces a valid note with a
        rule to sign by hand, which is what a courier drop with nobody senior on
        the dock actually needs.
      */}
      <Dialog open={isSignOpen} onOpenChange={setIsSignOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Delivery note</DialogTitle>
            <DialogDescription>
              Sign to confirm this consignment was received. You can skip signing and print the
              note to sign by hand instead.
            </DialogDescription>
          </DialogHeader>
          <div className="mt-4 flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Typography variant="bodySm" colorRole="muted">
                Supplier address
              </Typography>
              <textarea
                value={supplierAddress}
                onChange={(e) => setSupplierAddress(e.target.value)}
                rows={3}
                placeholder={'Supplier name\nStreet\nCity, Postcode\nCountry'}
                className="w-full rounded-lg border-2 border-border-primary bg-fill-primary p-3 text-base focus:border-text-primary focus:outline-none"
              />
              <Typography variant="bodyXs" colorRole="muted">
                Who the goods were bought from, as it should read on the note. Saved to the
                shipment, so it is only typed once.
              </Typography>
            </div>

            <div className="flex flex-col gap-1.5">
              <Typography variant="bodySm" colorRole="muted">
                Received by
              </Typography>
              <input
                type="text"
                value={signedBy}
                onChange={(e) => setSignedBy(e.target.value)}
                placeholder="Name of the person checking the goods in"
                className="w-full rounded-lg border-2 border-border-primary bg-fill-primary p-3 text-base focus:border-text-primary focus:outline-none"
              />
            </div>
            <SignaturePad onChange={setSignature} label="Signature" />
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                onClick={() =>
                  generateDeliveryNote({
                    shipmentId,
                    supplierAddress: supplierAddress.trim() || undefined,
                  })
                }
                isDisabled={isGeneratingDN || !supplierAddress.trim()}
                className="flex-1"
              >
                Without signature
              </Button>
              <Button
                variant="default"
                onClick={() =>
                  generateDeliveryNote({
                    shipmentId,
                    signatureDataUrl: signature ?? undefined,
                    signedBy: signedBy.trim() || undefined,
                    supplierAddress: supplierAddress.trim() || undefined,
                  })
                }
                isDisabled={
                  isGeneratingDN || !signature || !signedBy.trim() || !supplierAddress.trim()
                }
                className="flex-1"
              >
                {isGeneratingDN ? 'Generating...' : 'Sign and generate'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ShipmentDetailPage;
