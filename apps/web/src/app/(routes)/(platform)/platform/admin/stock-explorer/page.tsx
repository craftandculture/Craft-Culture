'use client';

import {
  IconAdjustments,
  IconAnchor,
  IconArrowsDiagonal,
  IconArrowsDiagonalMinimize2,
  IconArrowsExchange,
  IconBuildingWarehouse,
  IconCamera,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsLeft,
  IconChevronsRight,
  IconCircleCheck,
  IconColumns3,
  IconCurrencyDollar,
  IconDeviceFloppy,
  IconDownload,
  IconHistory,
  IconLayoutRows,
  IconLoader2,
  IconLock,
  IconLockOpen,
  IconMinus,
  IconPackage,
  IconPencil,
  IconPlus,
  IconPrinter,
  IconSearch,
  IconShip,
  IconSortAscending,
  IconSortDescending,
  IconTags,
  IconUsers,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';

import AdminPageHeader from '@/app/_admin/components/AdminPageHeader';
import ShipmentStatusBadge from '@/app/_logistics/components/ShipmentStatusBadge';
import StockChecksCard from '@/app/_stockCheck/components/StockChecksCard';
import Button from '@/app/_ui/components/Button/Button';
import ButtonContent from '@/app/_ui/components/Button/ButtonContent';
import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import StatusPill from '@/app/_ui/components/StatusPill/StatusPill';
import Typography from '@/app/_ui/components/Typography/Typography';
import AddToStockPanel from '@/app/_wms/components/AddToStockPanel';
import PackBadge from '@/app/_wms/components/PackBadge';
import ProductMovementHistory from '@/app/_wms/components/ProductMovementHistory';
import StockForSaleToggle from '@/app/_wms/components/StockForSaleToggle';
import TakeOutOfStockPanel from '@/app/_wms/components/TakeOutOfStockPanel';
import WineColourBadge from '@/app/_wms/components/WineColourBadge';
import useLabelOwner from '@/app/_wms/hooks/useLabelOwner';
import usePrint from '@/app/_wms/hooks/usePrint';
import PrinterProvider from '@/app/_wms/providers/PrinterProvider';
import describeStockQuantity, {
  QTY_HEADING,
} from '@/app/_wms/utils/describeStockQuantity';
import exportInboundToExcel from '@/app/_wms/utils/exportInboundToExcel';
import type { InboundExportProduct } from '@/app/_wms/utils/exportInboundToExcel';
import exportStockToExcel from '@/app/_wms/utils/exportStockToExcel';
import type { StockExportProduct } from '@/app/_wms/utils/exportStockToExcel';
import { generateBatchLabelsZpl } from '@/app/_wms/utils/generateLabelZpl';
import type { LabelData } from '@/app/_wms/utils/generateLabelZpl';
import generateStockPalletLabelZpl from '@/app/_wms/utils/generateStockPalletLabelZpl';
import isCraftCultureOwner from '@/app/_wms/utils/isCraftCultureOwner';
import { WINE_COLOURS, WINE_COLOUR_LABELS } from '@/app/_wms/utils/wineColour';
import type { WineColour } from '@/app/_wms/utils/wineColour';
import wineKeyOf from '@/app/_wms/utils/wineKeyOf';
import useTRPC, { useTRPCClient } from '@/lib/trpc/browser';
import fileHref from '@/utils/fileHref';

type SortField = 'productName' | 'totalCases' | 'vintage' | 'receivedAt';
type SortOrder = 'asc' | 'desc';
type QuickFilter =
  | 'all'
  | 'lowStock'
  | 'reserved'
  | 'expiring'
  | 'ownStock'
  | 'consignment'
  | 'inbound';
type CategoryFilter = 'Wine' | 'Spirits' | 'RTD';
type RowDensity = 'compact' | 'normal' | 'relaxed';

/** "btl" for a single-bottle row, "cs" for a case row */
const unitOf = (caseConfig: number | null | undefined) =>
  describeStockQuantity(0, caseConfig).unit;

/** Compact money formatter for the KPI cards ($1.2M / $489K / $842) */
const fmtMoney = (v: number) =>
  v >= 1_000_000
    ? `$${(v / 1_000_000).toFixed(2)}M`
    : v >= 1_000
      ? `$${(v / 1_000).toFixed(0)}K`
      : `$${v.toFixed(0)}`;

const DENSITY_CLASSES: Record<RowDensity, { td: string; text: string }> = {
  compact: { td: 'px-3 py-1.5', text: 'text-xs' },
  normal: { td: 'px-4 py-3', text: 'text-sm' },
  relaxed: { td: 'px-4 py-4', text: 'text-sm' },
};

const DEFAULT_COLUMNS = {
  producer: true,
  lwin18: true,
  vintage: true,
  size: true,
  pack: true,
  cases: true,
  available: true,
  reserved: true,
  importPrice: true,
  importCasePrice: true,
  locations: true,
  owners: true,
  status: true,
  bottles: true,
};

/** Load persisted preference from localStorage */
const loadPreference = <T,>(key: string, fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  try {
    const stored = localStorage.getItem(key);
    return stored ? (JSON.parse(stored) as T) : fallback;
  } catch {
    return fallback;
  }
};

/** Save preference to localStorage */
const savePreference = (key: string, value: unknown) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Silently fail if storage is full
  }
};

// ─── Skeleton Row ───────────────────────────────────────────────────────────

const SkeletonRow = ({ density }: { density: RowDensity }) => {
  const cls = DENSITY_CLASSES[density].td;
  return (
    <tr className="border-border-muted border-b">
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-4 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-48 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-28 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-36 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-12 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-10 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-10 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-10 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-8 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-8 animate-pulse rounded" />
      </td>
      <td className={cls}>
        <div className="bg-surface-muted h-4 w-16 animate-pulse rounded" />
      </td>
    </tr>
  );
};

// ─── Status Dot ─────────────────────────────────────────────────────────────

interface StatusIndicatorProps {
  expiryStatus: string;
  availableCases: number;
  /** Loose bottles left after a case was cracked — stock, just not in cases. */
  openBottles?: number;
}

const StatusIndicator = ({
  expiryStatus,
  availableCases,
  openBottles = 0,
}: StatusIndicatorProps) => {
  // Priority: expired > expiring (90 days) > stock level
  if (expiryStatus === 'expired') {
    return (
      <StatusPill tone="danger" dot>
        Expired
      </StatusPill>
    );
  }
  if (expiryStatus === 'warning') {
    return (
      <StatusPill tone="warning" dot>
        Expiring
      </StatusPill>
    );
  }
  if (availableCases === 0 && openBottles > 0) {
    // Not "Out" — there are bottles on the shelf, they just aren't a case.
    return (
      <StatusPill tone="warning" dot>
        {openBottles} loose
      </StatusPill>
    );
  }
  if (availableCases === 0) {
    return (
      <StatusPill tone="neutral" dot>
        Out
      </StatusPill>
    );
  }
  if (availableCases === 1) {
    return (
      <StatusPill tone="danger" dot>
        Final
      </StatusPill>
    );
  }
  if (availableCases <= 2) {
    return (
      <StatusPill tone="warning" dot>
        Low
      </StatusPill>
    );
  }
  return (
    <StatusPill tone="success" dot>
      Good
    </StatusPill>
  );
};

// ─── Owner Badge ────────────────────────────────────────────────────────────

const OwnerBadge = ({ name }: { name: string }) => {
  const isCnC = name === 'Craft & Culture';
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${
        isCnC
          ? 'bg-text-primary/10 text-text-primary'
          : 'bg-surface-muted text-text-secondary'
      }`}
    >
      {name}
    </span>
  );
};

// ─── Pagination Button ──────────────────────────────────────────────────────

const PaginationButton = ({
  onClick,
  disabled,
  icon,
}: {
  onClick: () => void;
  disabled: boolean;
  icon: React.ReactNode;
}) => (
  <button
    onClick={onClick}
    disabled={disabled}
    className="text-text-muted hover:bg-fill-primary-hover hover:text-text-primary rounded-md p-2.5 transition-colors disabled:opacity-30 disabled:hover:bg-transparent"
  >
    {icon}
  </button>
);

// ─── Print Cell ─────────────────────────────────────────────────────────────

interface PrintCellProps {
  maxQty: number;
  defaultQty?: number;
  onPrint: (qty: number) => void;
}

const PrintCell = ({ maxQty, defaultQty, onPrint }: PrintCellProps) => {
  const initialQty = defaultQty ?? maxQty;
  const [editing, setEditing] = useState(false);
  const [qty, setQty] = useState(initialQty);

  if (!editing) {
    return (
      <td className="px-3 py-2 text-right">
        <button
          onClick={(e) => {
            e.stopPropagation();
            setQty(initialQty);
            setEditing(true);
          }}
          className="text-text-muted hover:bg-surface-muted hover:text-text-primary rounded p-1 transition-colors"
          title="Print labels"
          aria-label="Print labels"
        >
          <IconPrinter className="h-4 w-4" />
        </button>
      </td>
    );
  }

  return (
    <td className="px-3 py-2 text-right">
      <div className="flex items-center justify-end gap-1.5">
        <input
          type="number"
          min={1}
          max={maxQty}
          value={qty}
          onChange={(e) =>
            setQty(Math.max(1, Math.min(maxQty, Number(e.target.value) || 1)))
          }
          onClick={(e) => e.stopPropagation()}
          className="border-border-primary bg-background-primary focus:border-text-primary w-12 rounded border px-1.5 py-0.5 text-center text-xs tabular-nums focus:outline-none"
        />
        <button
          onClick={(e) => {
            e.stopPropagation();
            onPrint(qty);
            setEditing(false);
          }}
          className="bg-text-primary hover:bg-text-primary/90 rounded px-2 py-0.5 text-[11px] font-medium text-white transition-colors"
        >
          Print
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation();
            setEditing(false);
          }}
          className="text-text-muted hover:text-text-primary rounded p-0.5"
        >
          <IconX className="h-3 w-3" />
        </button>
      </div>
    </td>
  );
};

// ─── BOE Cell (click-to-edit) ────────────────────────────────────────────────

const BoeCell = ({
  value,
  onSave,
}: {
  value: string | null;
  onSave: (v: string) => void;
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? '');

  if (!editing) {
    return (
      <td className="text-text-muted hidden px-3 py-2 font-mono text-xs sm:table-cell">
        <button
          type="button"
          className="cursor-pointer hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            setDraft(value ?? '');
            setEditing(true);
          }}
        >
          {value || '—'}
        </button>
      </td>
    );
  }

  return (
    <td className="hidden px-3 py-2 sm:table-cell">
      <form
        className="flex items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const trimmed = draft.trim();
          if (trimmed !== (value ?? '')) {
            onSave(trimmed);
          }
          setEditing(false);
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          className="border-border-primary bg-background-primary focus:border-text-primary w-28 rounded border px-1.5 py-0.5 font-mono text-xs focus:outline-none"
          placeholder="RE BOE" aria-label="Re-export BOE number"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setEditing(false);
              setDraft(value ?? '');
            }
          }}
        />
        <button
          type="submit"
          onClick={(e) => e.stopPropagation()}
          className="bg-text-primary hover:bg-text-primary/90 rounded px-2 py-0.5 text-[11px] font-medium text-white transition-colors"
        >
          Save
        </button>
      </form>
    </td>
  );
};

// ─── Import Price Cell (click-to-edit) ────────────────────────────────────────

const ImportPriceCell = ({
  value,
  onSave,
  density,
}: {
  value: number | null;
  onSave: (v: number) => void;
  density: string;
}) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value?.toFixed(2) ?? '');

  if (!editing) {
    return (
      <td className={`${density} hidden text-right tabular-nums lg:table-cell`}>
        <button
          type="button"
          className="text-text-muted hover:text-text-primary cursor-pointer hover:underline"
          onClick={(e) => {
            e.stopPropagation();
            setDraft(value?.toFixed(2) ?? '');
            setEditing(true);
          }}
        >
          {value != null ? `$${value.toFixed(2)}` : '—'}
        </button>
      </td>
    );
  }

  return (
    <td className={`${density} hidden lg:table-cell`}>
      <form
        className="flex items-center justify-end gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          const num = parseFloat(draft);
          if (!isNaN(num) && num > 0 && num !== value) {
            onSave(num);
          }
          setEditing(false);
        }}
      >
        <span className="text-text-muted text-xs">$</span>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onClick={(e) => e.stopPropagation()}
          className="border-border-primary bg-background-primary focus:border-text-primary w-20 rounded border px-1.5 py-0.5 text-right font-mono text-xs tabular-nums focus:outline-none"
          placeholder="0.00" aria-label="Amount"
          type="number"
          step="0.01"
          min="0"
          autoFocus
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setEditing(false);
              setDraft(value?.toFixed(2) ?? '');
            }
          }}
        />
        <button
          type="submit"
          onClick={(e) => e.stopPropagation()}
          className="bg-text-primary hover:bg-text-primary/90 rounded px-2 py-0.5 text-[11px] font-medium text-white transition-colors"
        >
          Save
        </button>
      </form>
    </td>
  );
};

// ─── Reservation Holders ────────────────────────────────────────────────────

interface ReservationHoldersProps {
  stockIds: string[];
  /** Cases the product row says are reserved, used for the orphan case. */
  reservedCases: number;
  /** Stock row to hand an orphaned counter back to. */
  primaryStockId: string | null;
  /** Bottles per case, so a single-bottle hold reads as bottles */
  caseConfig: number | null;
}

/**
 * Name the orders holding this product's reserved cases
 *
 * "Reserved: 4" is not an answer to "reserved for whom?", and until now the
 * only way to find out was a database query — the existing endpoint went from
 * an order to its stock, never the other way.
 *
 * Loaded only when a row is expanded and something is actually reserved, so
 * the common case costs nothing.
 */
const ReservationHolders = ({
  stockIds,
  reservedCases,
  primaryStockId,
  caseConfig,
}: ReservationHoldersProps) => {
  const api = useTRPC();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    ...api.wms.admin.ownership.getStockReservations.queryOptions({ stockIds }),
    enabled: stockIds.length > 0,
  });

  /*
   * Hand held cases back to availableCases. Needed because a hold can outlive
   * the thing that made it — a PCO approved before the WMS/PCO decoupling, or
   * an order released without its reservation being cleared — and until now the
   * only remedy was a database query.
   */
  const releaseMutation = useMutation({
    ...api.wms.admin.ownership.release.mutationOptions(),
    onSuccess: (result) => {
      void queryClient.invalidateQueries();
      toast.success(result.message);
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to release reservation');
    },
  });

  const release = (stockId: string, quantityCases: number, label: string) => {
    releaseMutation.mutate({
      stockId,
      quantityCases,
      reason: `Released from Stock Explorer (${label})`,
    });
  };

  if (isLoading) {
    return (
      <Typography variant="bodyXs" colorRole="muted" className="px-4 pb-4 sm:px-8">
        Looking up what is holding these cases...
      </Typography>
    );
  }

  const reservations = data?.reservations ?? [];

  if (reservations.length === 0) {
    /*
      Reserved with nothing holding it is a stuck counter, not a promise to a
      customer — an order released or deleted without its reservation being
      cleared. Saying so is more use than an empty panel.
    */
    return (
      <div className="border-border-muted flex flex-wrap items-center gap-3 border-t px-4 py-3 sm:px-8">
        <Typography variant="bodyXs" className="flex-1 text-amber-600">
          Cases are marked reserved but no active order holds them — the
          reservation was left behind when an order was released or removed.
        </Typography>
        {primaryStockId && reservedCases > 0 && (
          <Button
            variant="outline"
            size="sm"
            className="h-8 shrink-0 border-amber-400 text-amber-700"
            onClick={() =>
              release(primaryStockId, reservedCases, 'stuck counter')
            }
            disabled={releaseMutation.isPending}
          >
            <ButtonContent
              iconLeft={releaseMutation.isPending ? IconLoader2 : IconLockOpen}
            >
              {releaseMutation.isPending
                ? 'Releasing…'
                : `Release ${reservedCases}`}
            </ButtonContent>
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="border-border-muted border-t px-4 py-3 sm:px-8">
      <Typography
        variant="bodyXs"
        className="text-text-muted mb-2 font-semibold uppercase tracking-wider"
      >
        Reserved for
      </Typography>
      <div className="flex flex-wrap gap-2">
        {reservations.map((reservation) => (
          <span
            key={reservation.id}
            className="border-border-muted bg-background-primary inline-flex items-center gap-2 rounded-md border px-2 py-1 text-xs"
          >
            <span className="font-medium">{reservation.orderNumber}</span>
            {reservation.clientName ? (
              <span className="text-text-primary">{reservation.clientName}</span>
            ) : null}
            <span className="text-text-muted">
              {describeStockQuantity(reservation.quantityCases, caseConfig).long}
            </span>
            <span className="text-text-muted uppercase">
              {reservation.orderType === 'zoho_draft' ? 'draft SO' : reservation.orderType}
            </span>
            <button
              type="button"
              title={`Release ${describeStockQuantity(reservation.quantityCases, caseConfig).long} held by ${reservation.orderNumber}`}
              onClick={() =>
                release(
                  reservation.stockId,
                  reservation.quantityCases,
                  reservation.orderNumber,
                )
              }
              disabled={releaseMutation.isPending}
              className="text-text-muted hover:bg-surface-muted hover:text-amber-700 -mr-1 rounded p-0.5 transition-colors disabled:opacity-40"
            >
              <IconLockOpen className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
      </div>
    </div>
  );
};

// ─── Product Row ────────────────────────────────────────────────────────────

interface ProductRowProps {
  product: {
    lwin18: string;
    productName: string;
    producer: string | null;
    vintage: string | null;
    bottleSize: string | null;
    caseConfig: number | null;
    totalCases: number;
    availableCases: number;
    reservedCases: number;
    locationCount: number;
    ownerCount: number;
    expiryStatus: string;
    totalBottles: number;
    locations: {
      stockId: string;
      locationCode: string;
      locationType: string;
      storageMethod: string | null;
      quantityCases: number;
      availableCases: number;
      openBottles: number | null;
      ownerId: string;
      ownerName: string;
      ownerCode?: string | null;
      notForSale?: boolean;
      lotNumber: string | null;
      expiryDate: Date | null;
      reExportBoeNumber: string | null;
      photos: string[] | null;
    }[];
  };
  isExpanded: boolean;
  onToggle: () => void;
  density: RowDensity;
  visibleColumns: Record<string, boolean>;
  onPrintLabels: (
    product: ProductRowProps['product'],
    loc: ProductRowProps['product']['locations'][number],
    qty: number,
  ) => void;
  onUpdateBoe: (stockId: string, value: string) => void;
  onAdjustStock: (stockId: string, newQuantity: number, reason: string) => void;
  onCorrectPack: (
    stockId: string,
    newCaseConfig: number,
    reason: string,
    newVintage?: number,
    newLwin7?: string,
    quantityCases?: number,
    newProductName?: string,
  ) => void;
  onEditName: (
    lwin18: string,
    productName: string,
    producer: string | null,
  ) => void;
  isAdjusting: boolean;
  isCorrectingPack: boolean;
  editingLwin18: string | null;
  onStartEditName: (lwin18: string) => void;
  onCancelEditName: () => void;
  importPrice: number | null;
  onSetImportPrice: (lwin18: string, price: number) => void;
  onTransferOwnership: (
    stockId: string,
    newOwnerId: string,
    qty: number,
    notes?: string,
    putOnSale?: boolean,
  ) => void;
  isTransferring: boolean;
  partners: { id: string; name: string; type: string }[];
  /**
   * Names of confusingly-similar wines also in stock (same vintage,
   * near-identical name).
   */
  lookalikeTwins?: string[];
  /** Show wine names in full, wrapping, rather than clipped to the column */
  fullNames?: boolean;
  /** Red, white, rosé and so on; unset until Liv-ex or staff give one */
  colour?: WineColour | null;
}

const ProductRow = ({
  product,
  isExpanded,
  onToggle,
  density,
  visibleColumns,
  onPrintLabels,
  onUpdateBoe,
  onAdjustStock,
  onCorrectPack,
  onEditName,
  isAdjusting,
  isCorrectingPack,
  editingLwin18,
  onStartEditName,
  onCancelEditName,
  importPrice,
  onSetImportPrice,
  onTransferOwnership,
  isTransferring,
  partners,
  lookalikeTwins,
  fullNames,
  colour,
}: ProductRowProps) => {
  // Bottles left loose in a bay after a case was cracked. They are stock, but
  // the case count cannot express them — 0 cases, 5 bottles.
  const looseBottles = (product.locations ?? []).reduce(
    (sum, location) => sum + (location.openBottles ?? 0),
    0,
  );

  const [adjustingStockId, setAdjustingStockId] = useState<string | null>(null);
  const [adjustQty, setAdjustQty] = useState(0);
  const [adjustReason, setAdjustReason] = useState('');
  const [packStockId, setPackStockId] = useState<string | null>(null);
  const [takingOut, setTakingOut] = useState(false);
  const [addingMore, setAddingMore] = useState(false);
  const [packConfig, setPackConfig] = useState(0);
  const [packReason, setPackReason] = useState('');
  const [packVintage, setPackVintage] = useState('');
  const [packLwin7, setPackLwin7] = useState('');
  const [packCases, setPackCases] = useState('');
  const [packName, setPackName] = useState('');
  const [transferringStockId, setTransferringStockId] = useState<string | null>(
    null,
  );
  const [transferOwnerId, setTransferOwnerId] = useState('');
  const [transferQty, setTransferQty] = useState(0);
  const [transferNotes, setTransferNotes] = useState('');
  const [transferPutOnSale, setTransferPutOnSale] = useState(false);
  const [lightboxPhotos, setLightboxPhotos] = useState<string[] | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  /*
    The pack the CODE claims, which is not always the pack the row holds.

    HAMA Rum Signature sat as RUMHAM700B-0000-12-00700 with a 6-pack config,
    and 58 cases x 6 was the 348 bottles the row itself reported. The config
    was right and the code was wrong — and every SKU-keyed lookup reads the
    code, so it is worth correcting on its own.
  */
  const codePack = Number(product.lwin18.split('-').at(-2)) || 0;
  const codeDisagrees =
    codePack > 0 && codePack !== (product.caseConfig ?? 0);
  const packLwin7Changed =
    /^\d{7}$/.test(packLwin7) && !product.lwin18.startsWith(`${packLwin7}-`);
  const packVintageChanged =
    /^\d{4}$/.test(packVintage) && packVintage !== (product.vintage ?? '');

  const editingName = editingLwin18 === product.lwin18;
  const isSaving = editingLwin18 === `saving:${product.lwin18}`;
  const [editName, setEditName] = useState(product.productName);
  const [editProducer, setEditProducer] = useState(product.producer ?? '');
  const dc = DENSITY_CLASSES[density];
  const tdClass = dc.td;
  const tdClassRight = `${dc.td} text-right tabular-nums`;

  return (
    <>
      <tr
        onClick={onToggle}
        className={`border-border-muted even:bg-surface-muted/20 hover:bg-surface-muted/60 cursor-pointer border-b transition-colors ${dc.text}`}
      >
        {/* Expand chevron */}
        <td className={`${tdClass} text-text-muted w-8`}>
          <IconChevronDown
            className={`h-4 w-4 transition-transform ${isExpanded ? 'text-text-primary' : '-rotate-90'}`}
          />
        </td>

        {/* Product name */}
        <td
          className={`${tdClass} text-text-primary max-w-[360px] font-medium`}
        >
          {editingName || isSaving ? (
            <div
              className="flex items-center gap-1.5"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex flex-col gap-1">
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="border-border-muted bg-background-primary text-text-primary focus:border-text-primary h-7 w-full rounded border px-2 text-sm focus:outline-none"
                  placeholder="Product name" aria-label="Product name"
                  autoFocus
                />
                <input
                  type="text"
                  value={editProducer}
                  onChange={(e) => setEditProducer(e.target.value)}
                  className="border-border-muted bg-background-primary text-text-muted focus:border-text-primary h-7 w-full rounded border px-2 text-xs focus:outline-none"
                  placeholder="Producer" aria-label="Producer"
                />
              </div>
              <button
                onClick={() => {
                  if (editName.trim()) {
                    void onEditName(
                      product.lwin18,
                      editName.trim(),
                      editProducer.trim() || null,
                    );
                  }
                }}
                disabled={isSaving || !editName.trim()}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded bg-emerald-500 text-white transition-colors hover:bg-emerald-600 disabled:opacity-50"
              >
                {isSaving ? (
                  <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <IconDeviceFloppy className="h-3.5 w-3.5" />
                )}
              </button>
              <button
                onClick={() => {
                  onCancelEditName();
                  setEditName(product.productName);
                  setEditProducer(product.producer ?? '');
                }}
                className="bg-surface-muted text-text-muted flex h-7 w-7 shrink-0 items-center justify-center rounded transition-colors hover:bg-red-50 hover:text-red-500"
              >
                <IconX className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div
              className={`group/name flex items-center gap-1.5 ${
                fullNames ? 'flex-wrap' : 'truncate'
              }`}
            >
              {/*
                Truncation hides the part that distinguishes one wine from
                another: two Masseria Alfano rows read identically to the pixel
                and differ only past the ellipsis. Full names wrap rather than
                clip, so the row grows instead of the name disappearing.
              */}
              <span
                className={fullNames ? '' : 'truncate'}
                title={product.productName}
              >
                {product.productName}
              </span>
              <WineColourBadge colour={colour} />
              <PackBadge
                pack={product.caseConfig}
                bottleSize={product.bottleSize}
              />
              {lookalikeTwins && lookalikeTwins.length > 0 && (
                <span
                  title={`Lookalike — easily confused with: ${lookalikeTwins.join(', ')}. Check the LWIN when picking.`}
                  className="shrink-0 rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-700 dark:bg-red-900/30 dark:text-red-300"
                >
                  ⚠ lookalike
                </span>
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setEditName(product.productName);
                  setEditProducer(product.producer ?? '');
                  onStartEditName(product.lwin18);
                }}
                className="text-text-muted/40 hover:bg-surface-muted hover:text-text-primary hidden shrink-0 rounded p-0.5 transition-colors group-hover/name:inline-flex"
              >
                <IconPencil className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </td>

        {/* Producer */}
        {visibleColumns.producer && (
          <td
            className={`${tdClass} text-text-muted hidden max-w-[160px] truncate lg:table-cell`}
          >
            {product.producer ?? '—'}
          </td>
        )}

        {/* LWIN18 */}
        {visibleColumns.lwin18 && (
          <td
            className={`${tdClass} text-text-muted hidden font-mono text-xs lg:table-cell`}
          >
            {product.lwin18}
          </td>
        )}

        {/* Vintage */}
        {visibleColumns.vintage && (
          <td className={`${tdClass} text-text-primary`}>
            {product.vintage ?? '—'}
          </td>
        )}

        {/* Size */}
        {visibleColumns.size && (
          <td className={`${tdClass} text-text-muted hidden xl:table-cell`}>
            {product.bottleSize ?? '75cl'}
          </td>
        )}

        {/* Pack */}
        {visibleColumns.pack && (
          <td className={`${tdClass} text-text-muted hidden xl:table-cell`}>
            {product.caseConfig ?? 12}
          </td>
        )}

        {/* Cases — with any loose bottles, which are stock the case count
            cannot express (a cracked case leaves 0 cases and 5 bottles). */}
        {visibleColumns.cases && (
          <td
            className={`${tdClassRight} text-text-primary text-base font-bold`}
          >
            {product.totalCases}
            <span className="text-text-muted ml-0.5 text-[10px] font-medium">{unitOf(product.caseConfig)}</span>
            {looseBottles > 0 && (
              <span className="ml-1 rounded bg-amber-100 px-1 py-px align-middle text-[10px] font-bold text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                +{looseBottles} loose
              </span>
            )}
          </td>
        )}

        {/* Available */}
        {visibleColumns.available && (
          <td className={tdClassRight}>
            <span
              className={
                product.availableCases > 0
                  ? 'text-text-primary font-semibold'
                  : 'text-text-muted'
              }
            >
              {product.availableCases}
            </span>
            <span className="text-text-muted ml-0.5 text-[10px] font-medium">{unitOf(product.caseConfig)}</span>
          </td>
        )}

        {/* Reserved */}
        {visibleColumns.reserved && (
          <td className={tdClassRight}>
            {product.reservedCases > 0 ? (
              <span className="font-medium text-amber-600">
                {product.reservedCases}
                <span className="text-text-muted ml-0.5 text-[10px] font-medium">{unitOf(product.caseConfig)}</span>
              </span>
            ) : (
              <span className="text-text-muted">—</span>
            )}
          </td>
        )}

        {/* Import Price per Bottle */}
        {visibleColumns.importPrice && (
          <ImportPriceCell
            value={importPrice}
            onSave={(v) => onSetImportPrice(product.lwin18, v)}
            density={tdClass}
          />
        )}

        {/* Import Price per Case (editable — saves as per-bottle) */}
        {visibleColumns.importCasePrice && (
          <ImportPriceCell
            value={
              importPrice != null
                ? importPrice * (product.caseConfig ?? 12)
                : null
            }
            onSave={(casePrice) => {
              const perBottle = casePrice / (product.caseConfig ?? 12);
              onSetImportPrice(
                product.lwin18,
                parseFloat(perBottle.toFixed(4)),
              );
            }}
            density={tdClass}
          />
        )}

        {/* Bottles */}
        {visibleColumns.bottles && (
          <td
            className={`${tdClassRight} text-text-muted hidden md:table-cell`}
          >
            {product.totalBottles}
          </td>
        )}

        {/* Locations */}
        {visibleColumns.locations && (
          <td
            className={`${tdClassRight} text-text-muted hidden md:table-cell`}
          >
            {product.locationCount}
          </td>
        )}

        {/* Owners */}
        {visibleColumns.owners && (
          <td
            className={`${tdClassRight} text-text-muted hidden lg:table-cell`}
          >
            {product.ownerCount}
          </td>
        )}

        {/* Status */}
        {visibleColumns.status && (
          <td className={`${tdClass} hidden lg:table-cell`}>
            <StatusIndicator
              expiryStatus={product.expiryStatus}
              openBottles={looseBottles}
              availableCases={product.availableCases}
            />
          </td>
        )}
      </tr>

      {/* Expanded location breakdown */}
      {isExpanded && product.locations.length > 0 && (
        <tr>
          <td colSpan={20} className="bg-surface-muted px-0 py-0">
            <div className="border-border-muted border-b px-4 py-4 sm:px-8">
              <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <Typography
                  variant="bodyXs"
                  className="text-text-muted font-semibold uppercase tracking-wider"
                >
                  Location Breakdown — {product.locations.length} record
                  {product.locations.length !== 1 ? 's' : ''}
                </Typography>
                <div className="flex gap-2">
                  <Link
                    href={`/platform/admin/wms/transfer?lwin18=${product.lwin18}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button variant="outline" size="xs">
                      <IconArrowsExchange className="mr-1 h-3 w-3" />
                      Transfer
                    </Button>
                  </Link>
                  <Link
                    href={`/platform/admin/wms/labels?search=${product.lwin18}`}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Button variant="outline" size="xs">
                      <IconTags className="mr-1 h-3 w-3" />
                      Labels
                    </Button>
                  </Link>
                  <Button
                    variant={showHistory ? 'default' : 'outline'}
                    colorRole={showHistory ? 'brand' : undefined}
                    size="xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowHistory((v) => !v);
                    }}
                  >
                    <IconHistory className="mr-1 h-3 w-3" />
                    History
                  </Button>
                  <Button
                    variant={adjustingStockId ? 'default' : 'outline'}
                    colorRole={adjustingStockId ? 'brand' : undefined}
                    size="xs"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (adjustingStockId) {
                        setAdjustingStockId(null);
                        setAdjustQty(0);
                        setAdjustReason('');
                      } else if (product.locations[0]) {
                        setAdjustingStockId(product.locations[0].stockId);
                        setAdjustQty(product.locations[0].quantityCases);
                        setAdjustReason('');
                      }
                    }}
                  >
                    <IconAdjustments className="mr-1 h-3 w-3" />
                    {adjustingStockId ? 'Cancel' : 'Adjust'}
                  </Button>
                  <Button
                    variant={takingOut ? 'default' : 'outline'}
                    size="xs"
                    title="Samples, marketing, breakage, collected: bottles leave with a reason the owner's statement shows"
                    onClick={(e) => {
                      e.stopPropagation();
                      setTakingOut((v) => !v);
                    }}
                  >
                    <IconPackage className="mr-1 h-3 w-3" />
                    {takingOut ? 'Cancel' : 'Take out'}
                  </Button>
                  <Button
                    variant={packStockId ? 'default' : 'outline'}
                    size="xs"
                    title="Correct the pack size or vintage when it was recorded wrongly — keeps the case count; the code and case labels are reissued"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (packStockId) {
                        setPackStockId(null);
                        setPackReason('');
                      } else if (product.locations[0]) {
                        setPackStockId(product.locations[0].stockId);
                        setPackConfig(product.caseConfig ?? 0);
                        setPackVintage(product.vintage ?? '');
                        setPackLwin7(product.lwin18.split('-')[0] ?? '');
                        setPackCases('');
                        setPackName('');
                        setPackReason('');
                      }
                    }}
                  >
                    <IconPackage className="mr-1 h-3 w-3" />
                    {packStockId ? 'Cancel' : 'Fix pack / vintage'}
                  </Button>
                  <Button
                    variant={addingMore ? 'default' : 'outline'}
                    size="xs"
                    title="Wine that missed receiving: add it to an owner's stock, dated the day it arrived"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAddingMore((v) => !v);
                    }}
                  >
                    <IconPlus className="mr-1 h-3 w-3" />
                    {addingMore ? 'Cancel' : 'Add more'}
                  </Button>
                </div>
              </div>
              {addingMore && (
                <div className="mb-2">
                  <AddToStockPanel
                    template={{
                      lwin18: product.lwin18,
                      productName: product.productName,
                      caseConfig: product.caseConfig,
                      ownerId: product.locations[0]?.ownerId,
                      locationCode: product.locations[0]?.locationCode,
                    }}
                    onClose={() => setAddingMore(false)}
                  />
                </div>
              )}
              {takingOut && (
                <div className="mb-2">
                  <TakeOutOfStockPanel
                    productName={product.productName}
                    caseConfig={product.caseConfig}
                    locations={product.locations}
                    onClose={() => setTakingOut(false)}
                  />
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-text-muted text-[11px] uppercase tracking-wider">
                      <th className="px-3 py-1.5 text-left">Location</th>
                      <th className="px-3 py-1.5 text-left">Storage</th>
                      <th className="px-3 py-1.5 text-right">Qty</th>
                      <th className="px-3 py-1.5 text-right">Avail</th>
                      <th className="w-[100px] px-3 py-1.5 text-left">
                        <span className="sr-only">Status</span>
                      </th>
                      <th className="px-3 py-1.5 text-left">Owner</th>
                      <th className="hidden px-3 py-1.5 text-left sm:table-cell">
                        Lot
                      </th>
                      <th className="hidden px-3 py-1.5 text-left sm:table-cell">
                        Expiry
                      </th>
                      <th className="hidden px-3 py-1.5 text-left sm:table-cell">
                        RE BOE
                      </th>
                      <th className="hidden px-3 py-1.5 text-center sm:table-cell">
                        Photos
                      </th>
                      <th className="px-3 py-1.5 text-right">Print</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.locations.map((loc) => {
                      // Availability ratio: how much of this location's stock is available
                      const availPercent =
                        loc.quantityCases > 0
                          ? (loc.availableCases / loc.quantityCases) * 100
                          : 0;
                      const barColor =
                        availPercent === 100
                          ? 'bg-emerald-500'
                          : availPercent >= 50
                            ? 'bg-text-primary'
                            : availPercent > 0
                              ? 'bg-amber-500'
                              : 'bg-gray-300';
                      const storageLabel =
                        loc.storageMethod === 'pallet'
                          ? 'Pallet'
                          : loc.storageMethod === 'mixed'
                            ? 'Mixed'
                            : 'Shelf';

                      const isThisAdjusting = adjustingStockId === loc.stockId;
                      const isThisTransferring =
                        transferringStockId === loc.stockId;

                      return (
                        <Fragment key={loc.stockId}>
                          <tr
                            className={`border-border-muted border-t ${isThisAdjusting ? 'bg-amber-50' : ''}`}
                            onClick={
                              adjustingStockId
                                ? (e) => {
                                    e.stopPropagation();
                                    setAdjustingStockId(loc.stockId);
                                    setAdjustQty(loc.quantityCases);
                                    setAdjustReason('');
                                  }
                                : undefined
                            }
                          >
                            <td className="text-text-primary px-3 py-2 font-mono text-xs font-medium">
                              {loc.locationCode}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`inline-flex items-center rounded px-1.5 py-0.5 text-[11px] font-medium ${
                                  loc.storageMethod === 'pallet'
                                    ? 'bg-purple-100 text-purple-700'
                                    : 'bg-blue-50 text-blue-600'
                                }`}
                              >
                                {storageLabel}
                              </span>
                            </td>
                            <td className="text-text-primary px-3 py-2 text-right font-medium tabular-nums">
                              {loc.quantityCases}
                              <span className="text-text-muted ml-0.5 text-[10px] font-medium">{unitOf(product.caseConfig)}</span>
                              {(loc.openBottles ?? 0) > 0 && (
                                <span
                                  title="Loose bottles from an opened case"
                                  className="ml-1 rounded bg-amber-100 px-1 py-px text-[10px] font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
                                >
                                  +{loc.openBottles} loose
                                </span>
                              )}
                            </td>
                            <td className="text-text-primary px-3 py-2 text-right tabular-nums">
                              {loc.availableCases}
                              <span className="text-text-muted ml-0.5 text-[10px] font-medium">{unitOf(product.caseConfig)}</span>
                            </td>
                            <td className="px-3 py-2">
                              <div className="bg-border-muted/40 h-2 w-full overflow-hidden rounded-full">
                                <div
                                  className={`h-full rounded-full ${barColor} transition-all`}
                                  style={{
                                    width: `${Math.min(availPercent, 100)}%`,
                                  }}
                                />
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="group/owner flex items-center gap-1">
                                <OwnerBadge name={loc.ownerName} />
                                {loc.ownerCode && (
                                  <span
                                    className="shrink-0 rounded bg-fill-muted px-1.5 py-px font-mono text-[11px] text-text-muted"
                                    title="Printed on this owner's labels instead of their name"
                                  >
                                    {loc.ownerCode}
                                  </span>
                                )}
                                <StockForSaleToggle
                                  stockId={loc.stockId}
                                  notForSale={loc.notForSale ?? false}
                                />
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setTransferringStockId(loc.stockId);
                                    setTransferOwnerId('');
                                    setTransferQty(loc.quantityCases);
                                    setTransferNotes('');
                                    setTransferPutOnSale(false);
                                    setAdjustingStockId(null);
                                  }}
                                  className="text-text-muted/40 hover:bg-surface-muted hover:text-text-primary inline-flex shrink-0 rounded p-0.5 opacity-0 transition-colors focus-visible:opacity-100 group-hover/owner:opacity-100"
                                  title="Change owner"
                                  aria-label="Change owner"
                                >
                                  <IconPencil className="h-3 w-3" />
                                </button>
                              </div>
                            </td>
                            <td className="text-text-muted hidden px-3 py-2 font-mono text-xs sm:table-cell">
                              {loc.lotNumber ?? '—'}
                            </td>
                            <td className="text-text-muted hidden px-3 py-2 sm:table-cell">
                              {loc.expiryDate
                                ? new Date(loc.expiryDate).toLocaleDateString(
                                    'en-GB',
                                  )
                                : '—'}
                            </td>
                            <BoeCell
                              value={loc.reExportBoeNumber}
                              onSave={(val) => onUpdateBoe(loc.stockId, val)}
                            />
                            <td className="hidden px-3 py-2 text-center sm:table-cell">
                              {loc.photos && loc.photos.length > 0 && (
                                <button
                                  type="button"
                                  className="text-text-muted hover:bg-surface-muted hover:text-text-primary inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs transition-colors"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setLightboxPhotos(loc.photos!);
                                    setLightboxIndex(0);
                                  }}
                                >
                                  <IconCamera className="h-3.5 w-3.5" />
                                  {loc.photos.length}
                                </button>
                              )}
                            </td>
                            <PrintCell
                              maxQty={loc.quantityCases}
                              defaultQty={
                                loc.storageMethod === 'pallet' ? 1 : undefined
                              }
                              onPrint={(qty) =>
                                onPrintLabels(product, loc, qty)
                              }
                            />
                          </tr>
                          {isThisAdjusting && (
                            <tr className="border-t border-amber-200 bg-amber-50">
                              <td colSpan={20} className="px-3 py-3">
                                <div
                                  className="flex flex-wrap items-center gap-3"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <span className="text-text-muted text-xs font-medium">
                                    Adjust qty:
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      className="border-border-primary bg-background-primary hover:bg-surface-muted flex h-8 w-8 items-center justify-center rounded border text-lg font-bold transition-colors"
                                      onClick={() =>
                                        setAdjustQty((q) => Math.max(0, q - 1))
                                      }
                                    >
                                      <IconMinus className="h-4 w-4" />
                                    </button>
                                    <input
                                      type="number"
                                      min={0}
                                      value={adjustQty}
                                      onChange={(e) =>
                                        setAdjustQty(
                                          Math.max(
                                            0,
                                            parseInt(e.target.value) || 0,
                                          ),
                                        )
                                      }
                                      className="border-border-primary bg-background-primary focus:border-text-primary h-8 w-16 rounded border text-center text-sm font-medium tabular-nums focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      className="border-border-primary bg-background-primary hover:bg-surface-muted flex h-8 w-8 items-center justify-center rounded border text-lg font-bold transition-colors"
                                      onClick={() => setAdjustQty((q) => q + 1)}
                                    >
                                      <IconPlus className="h-4 w-4" />
                                    </button>
                                  </div>
                                  {adjustQty !== loc.quantityCases && (
                                    <span
                                      className={`text-xs font-medium ${adjustQty > loc.quantityCases ? 'text-emerald-600' : 'text-red-600'}`}
                                    >
                                      {adjustQty > loc.quantityCases ? '+' : ''}
                                      {adjustQty - loc.quantityCases}
                                    </span>
                                  )}
                                  <input
                                    type="text"
                                    value={adjustReason}
                                    onChange={(e) =>
                                      setAdjustReason(e.target.value)
                                    }
                                    placeholder="Reason (required)" aria-label="Reason"
                                    className="border-border-primary bg-background-primary focus:border-text-primary h-8 min-w-[200px] flex-1 rounded border px-2 text-sm focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      adjustQty === loc.quantityCases ||
                                      !adjustReason.trim() ||
                                      isAdjusting
                                    }
                                    className="bg-text-primary hover:bg-text-primary/90 flex h-8 items-center gap-1 rounded px-3 text-sm font-medium text-white transition-colors disabled:opacity-50"
                                    onClick={() => {
                                      onAdjustStock(
                                        loc.stockId,
                                        adjustQty,
                                        adjustReason.trim(),
                                      );
                                      // Close the panel here (this row owns the state);
                                      // the page handles the toast + refetch on success.
                                      setAdjustingStockId(null);
                                      setAdjustQty(0);
                                      setAdjustReason('');
                                    }}
                                  >
                                    {isAdjusting ? (
                                      <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <IconCheck className="h-3.5 w-3.5" />
                                    )}
                                    Save
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                          {packStockId === loc.stockId && (
                            <tr className="border-t border-sky-200 bg-sky-50">
                              <td colSpan={20} className="px-3 py-3">
                                <div
                                  className="flex flex-wrap items-center gap-3"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <span className="text-text-muted text-xs font-medium">
                                    Bottles per case:
                                  </span>
                                  {codeDisagrees && (
                                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                                      The code says {codePack} a case, this row
                                      holds {product.caseConfig ?? 0}. Saving{' '}
                                      {product.caseConfig ?? 0} rewrites the
                                      code to match.
                                    </span>
                                  )}
                                  <input
                                    type="number"
                                    min={1}
                                    value={packConfig}
                                    onChange={(e) =>
                                      setPackConfig(
                                        Math.max(
                                          1,
                                          parseInt(e.target.value) || 1,
                                        ),
                                      )
                                    }
                                    className="border-border-primary bg-background-primary focus:border-text-primary h-8 w-16 rounded border text-center text-sm font-medium tabular-nums focus:outline-none"
                                  />
                                  {packConfig !== (product.caseConfig ?? 0) && (
                                    <span className="text-text-muted text-xs font-medium">
                                      {describeStockQuantity(loc.quantityCases, product.caseConfig).long}{' '}
                                      stay &middot;
                                      bottles{' '}
                                      <span className="line-through">
                                        {loc.quantityCases *
                                          (product.caseConfig ?? 0)}
                                      </span>{' '}
                                      <span
                                        className={
                                          packConfig > (product.caseConfig ?? 0)
                                            ? 'font-semibold text-emerald-600'
                                            : 'font-semibold text-red-600'
                                        }
                                      >
                                        {loc.quantityCases * packConfig}
                                      </span>
                                    </span>
                                  )}
                                  <span className="text-text-muted text-xs font-medium">
                                    Vintage:
                                  </span>
                                  <input
                                    type="number"
                                    min={1000}
                                    max={2100}
                                    value={packVintage}
                                    onChange={(e) =>
                                      setPackVintage(e.target.value)
                                    }
                                    aria-label="Vintage"
                                    className="border-border-primary bg-background-primary focus:border-text-primary h-8 w-20 rounded border text-center text-sm font-medium tabular-nums focus:outline-none"
                                  />
                                  {packVintageChanged && (
                                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                                      Code becomes{' '}
                                      {product.lwin18.replace(
                                        /^(\d{7})-\d{4}-/,
                                        `$1-${packVintage}-`,
                                      )}
                                    </span>
                                  )}
                                  <span className="text-text-muted text-xs font-medium">
                                    Wine code:
                                  </span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    maxLength={7}
                                    value={packLwin7}
                                    onChange={(e) =>
                                      setPackLwin7(
                                        e.target.value.replace(/\D/g, ''),
                                      )
                                    }
                                    aria-label="Wine code (LWIN7)"
                                    className="border-border-primary bg-background-primary focus:border-text-primary h-8 w-24 rounded border text-center text-sm font-medium tabular-nums focus:outline-none"
                                  />
                                  {packLwin7Changed && (
                                    <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-900">
                                      A different wine: code becomes{' '}
                                      {product.lwin18
                                        .replace(/^[^-]+/, packLwin7)
                                        .replace(
                                          /^(\d{7})-\d{4}-/,
                                          `$1-${packVintageChanged ? packVintage : (product.lwin18.split('-')[1] ?? '')}-`,
                                        )}
                                    </span>
                                  )}
                                  {packLwin7Changed && (
                                    <>
                                      <input
                                        type="number"
                                        min={1}
                                        max={loc.quantityCases}
                                        value={packCases}
                                        onChange={(e) =>
                                          setPackCases(e.target.value)
                                        }
                                        placeholder={`Cases (all ${loc.quantityCases})`}
                                        aria-label="Cases that are this wine"
                                        className="border-border-primary bg-background-primary focus:border-text-primary h-8 w-32 rounded border text-center text-sm font-medium tabular-nums focus:outline-none"
                                      />
                                      <input
                                        type="text"
                                        value={packName}
                                        onChange={(e) =>
                                          setPackName(e.target.value)
                                        }
                                        placeholder="Wine name"
                                        aria-label="Wine name"
                                        className="border-border-primary bg-background-primary focus:border-text-primary h-8 min-w-[200px] rounded border px-2 text-sm focus:outline-none"
                                      />
                                    </>
                                  )}
                                  <input
                                    type="text"
                                    value={packReason}
                                    onChange={(e) =>
                                      setPackReason(e.target.value)
                                    }
                                    placeholder="Reason (required)" aria-label="Reason"
                                    className="border-border-primary bg-background-primary focus:border-text-primary h-8 min-w-[200px] flex-1 rounded border px-2 text-sm focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    disabled={
                                      (packConfig ===
                                        (product.caseConfig ?? 0) &&
                                        packConfig === codePack &&
                                        !packVintageChanged &&
                                        !packLwin7Changed) ||
                                      (packLwin7 !== '' &&
                                        !/^\d{7}$/.test(packLwin7)) ||
                                      (packVintage !== '' &&
                                        !/^\d{4}$/.test(packVintage)) ||
                                      packConfig < 1 ||
                                      !packReason.trim() ||
                                      isCorrectingPack
                                    }
                                    className="bg-text-primary hover:bg-text-primary/90 flex h-8 items-center gap-1 rounded px-3 text-sm font-medium text-white transition-colors disabled:opacity-50"
                                    onClick={() => {
                                      onCorrectPack(
                                        loc.stockId,
                                        packConfig,
                                        packReason.trim(),
                                        packVintageChanged
                                          ? Number(packVintage)
                                          : undefined,
                                        packLwin7Changed ? packLwin7 : undefined,
                                        packLwin7Changed && Number(packCases) > 0
                                          ? Number(packCases)
                                          : undefined,
                                        packLwin7Changed && packName.trim()
                                          ? packName.trim()
                                          : undefined,
                                      );
                                      setPackStockId(null);
                                      setPackReason('');
                                    }}
                                  >
                                    {isCorrectingPack ? (
                                      <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <IconCheck className="h-3.5 w-3.5" />
                                    )}
                                    Save
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                          {isThisTransferring && (
                            <tr className="border-t border-purple-200 bg-purple-50">
                              <td colSpan={20} className="px-3 py-3">
                                <div
                                  className="flex flex-wrap items-center gap-3"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <span className="text-text-muted text-xs font-medium">
                                    Transfer to:
                                  </span>
                                  <select
                                    value={transferOwnerId}
                                    onChange={(e) => {
                                      const next = e.target.value;
                                      setTransferOwnerId(next);
                                      setTransferPutOnSale(
                                        !!loc.notForSale &&
                                          isCraftCultureOwner(
                                            partners.find((p) => p.id === next)
                                              ?.name,
                                          ),
                                      );
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    className="border-border-primary bg-background-primary focus:border-text-primary h-8 rounded border px-2 text-sm focus:outline-none"
                                  >
                                    <option value="">Select owner...</option>
                                    {partners
                                      .filter((p) => p.id !== loc.ownerId)
                                      .map((p) => (
                                        <option key={p.id} value={p.id}>
                                          {p.name}
                                        </option>
                                      ))}
                                  </select>
                                  <span className="text-text-muted text-xs font-medium">
                                    Qty:
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      className="border-border-primary bg-background-primary hover:bg-surface-muted flex h-8 w-8 items-center justify-center rounded border text-lg font-bold transition-colors"
                                      onClick={() =>
                                        setTransferQty((q) =>
                                          Math.max(1, q - 1),
                                        )
                                      }
                                    >
                                      <IconMinus className="h-4 w-4" />
                                    </button>
                                    <input
                                      type="number"
                                      min={1}
                                      max={loc.quantityCases}
                                      value={transferQty}
                                      onChange={(e) =>
                                        setTransferQty(
                                          Math.max(
                                            1,
                                            Math.min(
                                              loc.quantityCases,
                                              parseInt(e.target.value) || 1,
                                            ),
                                          ),
                                        )
                                      }
                                      onClick={(e) => e.stopPropagation()}
                                      className="border-border-primary bg-background-primary focus:border-text-primary h-8 w-16 rounded border text-center text-sm font-medium tabular-nums focus:outline-none"
                                    />
                                    <button
                                      type="button"
                                      className="border-border-primary bg-background-primary hover:bg-surface-muted flex h-8 w-8 items-center justify-center rounded border text-lg font-bold transition-colors"
                                      onClick={() =>
                                        setTransferQty((q) =>
                                          Math.min(loc.quantityCases, q + 1),
                                        )
                                      }
                                    >
                                      <IconPlus className="h-4 w-4" />
                                    </button>
                                  </div>
                                  {transferQty !== loc.quantityCases && (
                                    <span className="text-xs font-medium text-amber-600">
                                      Partial ({transferQty}/{loc.quantityCases}
                                      )
                                    </span>
                                  )}
                                  <input
                                    type="text"
                                    value={transferNotes}
                                    onChange={(e) =>
                                      setTransferNotes(e.target.value)
                                    }
                                    onClick={(e) => e.stopPropagation()}
                                    placeholder="Notes (optional)" aria-label="Transfer notes"
                                    className="border-border-primary bg-background-primary focus:border-text-primary h-8 min-w-[160px] flex-1 rounded border px-2 text-sm focus:outline-none"
                                  />
                                  {loc.notForSale && (
                                    <label
                                      className="text-text-primary flex items-center gap-1.5 text-xs font-medium"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={transferPutOnSale}
                                        onChange={(e) =>
                                          setTransferPutOnSale(e.target.checked)
                                        }
                                      />
                                      Put on sale
                                    </label>
                                  )}
                                  <button
                                    type="button"
                                    disabled={
                                      !transferOwnerId || isTransferring
                                    }
                                    className="flex h-8 items-center gap-1 rounded bg-purple-600 px-3 text-sm font-medium text-white transition-colors hover:bg-purple-700 disabled:opacity-50"
                                    onClick={() => {
                                      onTransferOwnership(
                                        loc.stockId,
                                        transferOwnerId,
                                        transferQty,
                                        transferNotes.trim() || undefined,
                                        transferPutOnSale || undefined,
                                      );
                                      setTransferringStockId(null);
                                    }}
                                  >
                                    {isTransferring ? (
                                      <IconLoader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <IconCheck className="h-3.5 w-3.5" />
                                    )}
                                    Transfer
                                  </button>
                                  <button
                                    type="button"
                                    className="text-text-muted hover:text-text-primary flex h-8 items-center rounded px-2 text-sm transition-colors"
                                    onClick={() => setTransferringStockId(null)}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/*
                Reserved cases were a number with nothing behind it. The stock
                screens said how many; naming the order that holds them meant
                reading the database by hand.
              */}
              {product.reservedCases > 0 && (
                <ReservationHolders
                  stockIds={product.locations.map((loc) => loc.stockId)}
                  reservedCases={product.reservedCases}
                  primaryStockId={product.locations[0]?.stockId ?? null}
                  caseConfig={product.caseConfig}
                />
              )}

              {showHistory && (
                <ProductMovementHistory lwin18={product.lwin18} />
              )}
            </div>
          </td>
        </tr>
      )}
      {lightboxPhotos &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80"
            onClick={() => setLightboxPhotos(null)}
          >
            <div
              className="relative max-h-[90vh] max-w-[90vw]"
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={fileHref(lightboxPhotos[lightboxIndex])}
                alt={`Receiving photo ${lightboxIndex + 1}`}
                className="max-h-[85vh] max-w-[85vw] rounded-lg object-contain"
              />
              <button
                type="button"
                className="text-text-primary absolute -right-3 -top-3 flex h-8 w-8 items-center justify-center rounded-full bg-surface-primary shadow-lg"
                onClick={() => setLightboxPhotos(null)}
              >
                <IconX className="h-4 w-4" />
              </button>
              {lightboxPhotos.length > 1 && (
                <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-3 rounded-full bg-black/60 px-4 py-2">
                  <button
                    type="button"
                    className="text-white disabled:opacity-30"
                    disabled={lightboxIndex === 0}
                    onClick={() => setLightboxIndex((i) => i - 1)}
                  >
                    <IconChevronLeft className="h-5 w-5" />
                  </button>
                  <span className="text-sm text-white">
                    {lightboxIndex + 1} / {lightboxPhotos.length}
                  </span>
                  <button
                    type="button"
                    className="text-white disabled:opacity-30"
                    disabled={lightboxIndex === lightboxPhotos.length - 1}
                    onClick={() => setLightboxIndex((i) => i + 1)}
                  >
                    <IconChevronRight className="h-5 w-5" />
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
};

// ─── Inbound Product Row ─────────────────────────────────────────────────────

interface InboundProduct {
  groupKey: string;
  productName: string;
  producer: string | null;
  lwin: string | null;
  vintage: number | null;
  bottleSizeMl: number | null;
  bottlesPerCase: number | null;
  expectedCases: number;
  costPerBottle: number | null;
  expectedBottles: number;
  shipmentCount: number;
  earliestEta: Date | null;
  latestEta: Date | null;
  category: string | null;
  /** Bought for someone on a purchase (Buying): not free to sell */
  earmarks?: { label: string; bottles: number }[];
  earmarkedBottles?: number;
  shipments: {
    shipmentId: string;
    shipmentNumber: string;
    shipmentStatus: string;
    partnerName: string | null;
    cases: number;
    eta: Date | null;
    ata: Date | null;
    originCountry: string | null;
  }[];
}

interface InboundProductRowProps {
  product: InboundProduct;
  isExpanded: boolean;
  /** Show wine names in full, wrapping, rather than clipped to the column */
  fullNames?: boolean;
  onToggle: () => void;
  density: RowDensity;
}

const InboundProductRow = ({
  product,
  isExpanded,
  onToggle,
  density,
  fullNames,
}: InboundProductRowProps) => {
  const dc = DENSITY_CLASSES[density];
  const tdClass = dc.td;
  const tdClassRight = `${dc.td} text-right tabular-nums`;

  const formatEta = (date: Date | null) => {
    if (!date) return '—';
    return new Date(date).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
  };

  const sizeLabel = product.bottleSizeMl
    ? product.bottleSizeMl >= 1000
      ? `${(product.bottleSizeMl / 1000).toFixed(1)}L`
      : `${product.bottleSizeMl / 10}cl`
    : '75cl';

  return (
    <>
      <tr
        onClick={onToggle}
        className={`border-border-muted cursor-pointer border-b border-l-2 border-l-blue-400 transition-colors hover:bg-blue-50/30 ${dc.text}`}
      >
        {/* Expand chevron */}
        <td className={`${tdClass} text-text-muted w-8`}>
          <IconChevronDown
            className={`h-4 w-4 transition-transform ${isExpanded ? 'text-blue-500' : '-rotate-90'}`}
          />
        </td>

        {/* Product name */}
        <td
          className={`${tdClass} text-text-primary font-medium ${
            fullNames ? 'min-w-[22rem]' : 'max-w-[280px] truncate'
          }`}
        >
          <span title={product.productName}>
            {product.productName}
          </span>
          {product.earmarks && product.earmarks.length > 0 && (
            <span
              title={product.earmarks.map((e) => `${e.bottles} btl: ${e.label}`).join('\n')}
              className="ml-2 inline-flex items-center rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-900"
            >
              Earmarked {product.earmarkedBottles} btl
            </span>
          )}
        </td>

        {/* Producer */}
        <td
          className={`${tdClass} text-text-muted hidden max-w-[160px] truncate lg:table-cell`}
        >
          {product.producer ?? '—'}
        </td>

        {/* LWIN */}
        <td
          className={`${tdClass} text-text-muted hidden font-mono text-xs xl:table-cell`}
        >
          {product.lwin ?? '—'}
        </td>

        {/* Vintage */}
        <td className={`${tdClass} text-text-primary`}>
          {product.vintage ?? '—'}
        </td>

        {/* Size */}
        <td className={`${tdClass} text-text-muted hidden 2xl:table-cell`}>
          {sizeLabel}
        </td>

        {/* Pack */}
        <td className={`${tdClass} text-text-muted hidden 2xl:table-cell`}>
          {product.bottlesPerCase ?? 12}
        </td>

        {/* Expected Cases */}
        <td className={`${tdClassRight} text-base font-bold text-blue-600`}>
          {product.expectedCases}
        </td>

        {/* ETA */}
        <td className={tdClassRight}>
          <span className="text-text-muted">
            {formatEta(product.earliestEta)}
          </span>
        </td>

        {/* Shipments */}
        <td className={tdClassRight}>
          <span className="text-text-muted">{product.shipmentCount}</span>
        </td>

        {/* Import $/btl */}
        <td
          className={`${tdClass} hidden text-right tabular-nums lg:table-cell`}
        >
          {product.costPerBottle != null ? (
            <span className="text-text-muted">
              ${product.costPerBottle.toFixed(2)}
            </span>
          ) : (
            <span className="text-text-muted">—</span>
          )}
        </td>

        {/* Import $/case */}
        <td
          className={`${tdClass} hidden text-right tabular-nums lg:table-cell`}
        >
          {product.costPerBottle != null ? (
            <span className="text-text-muted">
              $
              {(product.costPerBottle * (product.bottlesPerCase ?? 12)).toFixed(
                2,
              )}
            </span>
          ) : (
            <span className="text-text-muted">—</span>
          )}
        </td>

        {/* Bottles (hidden on inbound) */}
        <td className={`${tdClassRight} text-text-muted hidden md:table-cell`}>
          {product.expectedBottles}
        </td>

        {/* Locs placeholder */}
        <td className={`${tdClassRight} hidden md:table-cell`}>
          <span className="text-text-muted">—</span>
        </td>

        {/* Owners placeholder */}
        <td className={`${tdClassRight} hidden lg:table-cell`}>
          <span className="text-text-muted">—</span>
        </td>

        {/* Status */}
        <td className={`${tdClass} hidden lg:table-cell`}>
          <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-medium text-blue-700">
            <IconAnchor className="h-3 w-3" />
            Inbound
          </span>
        </td>
      </tr>

      {/* Expanded shipment breakdown */}
      {isExpanded && product.shipments.length > 0 && (
        <tr>
          <td colSpan={20} className="bg-blue-50/30 px-0 py-0">
            <div className="border-border-muted border-b px-4 py-4 sm:px-8">
              <Typography
                variant="bodyXs"
                className="text-text-muted mb-3 font-semibold uppercase tracking-wider"
              >
                Shipment Breakdown — {product.shipments.length} shipment
                {product.shipments.length !== 1 ? 's' : ''}
              </Typography>
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <thead>
                    <tr className="text-text-muted text-[11px] uppercase tracking-wider">
                      <th className="px-3 py-1.5 text-left">Shipment</th>
                      <th className="px-3 py-1.5 text-left">Status</th>
                      <th className="px-3 py-1.5 text-left">Partner</th>
                      <th className="px-3 py-1.5 text-right">Cases</th>
                      <th className="px-3 py-1.5 text-left">ETA</th>
                      <th className="hidden px-3 py-1.5 text-left sm:table-cell">
                        Origin
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.shipments.map((s) => (
                      <tr
                        key={s.shipmentId}
                        className="border-border-muted border-t"
                      >
                        <td className="px-3 py-2">
                          <Link
                            href={`/platform/admin/logistics/shipments/${s.shipmentId}`}
                            onClick={(e) => e.stopPropagation()}
                            className="text-text-primary font-medium hover:underline"
                          >
                            {s.shipmentNumber}
                          </Link>
                        </td>
                        <td className="px-3 py-2">
                          <ShipmentStatusBadge
                            status={s.shipmentStatus as 'booked'}
                          />
                        </td>
                        <td className="text-text-muted px-3 py-2">
                          {s.partnerName ?? '—'}
                        </td>
                        <td className="text-text-primary px-3 py-2 text-right font-medium tabular-nums">
                          {s.cases}
                        </td>
                        <td className="text-text-muted px-3 py-2">
                          {s.eta
                            ? new Date(s.eta).toLocaleDateString('en-GB')
                            : '—'}
                        </td>
                        <td className="text-text-muted hidden px-3 py-2 sm:table-cell">
                          {s.originCountry ?? '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
};

// ─── Column Toggle Popover ──────────────────────────────────────────────────

interface ColumnToggleProps {
  columns: Record<string, boolean>;
  onChange: (columns: Record<string, boolean>) => void;
}

const COLUMN_LABELS: Record<string, string> = {
  producer: 'Producer',
  lwin18: 'LWIN18',
  vintage: 'Vintage',
  size: 'Bottle Size',
  pack: 'Case Pack',
  cases: 'Total Qty',
  available: 'Available',
  reserved: 'Reserved',
  importPrice: 'Import $/btl',
  importCasePrice: 'Import $/case',
  bottles: 'Bottles',
  locations: 'Locations',
  owners: 'Owners',
  status: 'Status',
};

const ColumnToggle = ({ columns, onChange }: ColumnToggleProps) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <Button variant="ghost" size="sm" onClick={() => setOpen(!open)}>
        <IconColumns3 className="h-4 w-4" />
      </Button>
      {open && (
        <div className="border-border-muted bg-background-primary absolute right-0 top-full z-20 mt-1 w-48 rounded-lg border p-2 shadow-lg">
          <Typography
            variant="bodyXs"
            className="text-text-muted mb-2 px-2 font-semibold uppercase tracking-wider"
          >
            Columns
          </Typography>
          {Object.entries(COLUMN_LABELS).map(([key, label]) => (
            <label
              key={key}
              className="hover:bg-surface-muted flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm"
            >
              <input
                type="checkbox"
                checked={columns[key] ?? true}
                onChange={(e) => {
                  const next = { ...columns, [key]: e.target.checked };
                  onChange(next);
                }}
                className="border-border-primary accent-text-primary rounded"
              />
              {label}
            </label>
          ))}
        </div>
      )}
    </div>
  );
};

// ─── Main Page ──────────────────────────────────────────────────────────────

/**
 * Stock Explorer — best-in-class warehouse inventory search, filter, and
 * analysis tool
 */
const StockExplorerPage = () => {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const { print } = usePrint();
  const labelOwner = useLabelOwner();

  // Update RE BOE on a stock record
  const { mutate: updateBoe } = useMutation({
    ...api.wms.admin.stock.updateBoe.mutationOptions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.getByProduct.queryKey(),
      });
      toast.success('RE BOE updated');
    },
    onError: () => {
      toast.error('Failed to update RE BOE');
    },
  });

  const handleUpdateBoe = useCallback(
    (stockId: string, reExportBoeNumber: string) => {
      updateBoe({ stockId, reExportBoeNumber });
    },
    [updateBoe],
  );

  // Adjust stock quantity
  const { mutate: adjustStock, isPending: isAdjustingStock } = useMutation({
    ...api.wms.admin.stock.adjustQuantity.mutationOptions(),
    onSuccess: (data) => {
      // Note: the adjust panel state (adjustingStockId/adjustQty/adjustReason)
      // lives in ProductRow, not here — resetting it from this scope threw a
      // ReferenceError after the write committed, which surfaced as a false
      // "Failed to adjust" toast. The row closes its own panel on submit.
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.getByProduct.queryKey(),
      });
      if (data.noChange) {
        toast.info('No change needed');
      } else {
        toast.success(
          `Stock adjusted: ${data.oldQuantity} → ${data.newQuantity} cases`,
        );
      }
    },
    onError: (err) => {
      console.error('adjustStock failed:', err);
      toast.error(`Failed to adjust stock: ${err.message}`);
    },
  });

  const handleAdjustStock = useCallback(
    (stockId: string, newQuantity: number, reason: string) => {
      adjustStock({ stockId, newQuantity, reason });
    },
    [adjustStock],
  );

  // Correct a mis-recorded pack size (cases stay, bottles follow the new pack)
  const { mutate: correctPack, isPending: isCorrectingPack } = useMutation({
    ...api.wms.admin.stock.correctPackConfig.mutationOptions(),
    onSuccess: (data) => {
      // Panel state lives in ProductRow — see the adjust note above.
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.getByProduct.queryKey(),
      });
      if (data.noChange) {
        toast.info('No change needed');
      } else if ('wineChanged' in data && data.wineChanged) {
        toast.success(
          `Wine code corrected: now ${data.lwin18}${data.relabelled ? `, ${data.relabelled} case labels reissued — reprint them` : ''}`,
        );
      } else if ('vintageChanged' in data && data.vintageChanged) {
        toast.success(
          `Vintage corrected to ${data.vintage}: now ${data.lwin18}${data.relabelled ? `, ${data.relabelled} case labels reissued` : ''}`,
        );
      } else {
        toast.success(
          `Pack corrected to ${data.caseConfig}×: ${data.cases} cases, ${data.bottlesBefore ?? 'unknown'} → ${data.bottlesAfter} bottles`,
        );
      }
    },
    onError: (err) => {
      console.error('correctPack failed:', err);
      toast.error(`Failed to correct pack: ${err.message}`);
    },
  });

  const handleCorrectPack = useCallback(
    (
      stockId: string,
      newCaseConfig: number,
      reason: string,
      newVintage?: number,
      newLwin7?: string,
      quantityCases?: number,
      newProductName?: string,
    ) => {
      correctPack({
        stockId,
        newCaseConfig,
        reason,
        newVintage,
        newLwin7,
        quantityCases,
        newProductName,
      });
    },
    [correctPack],
  );

  // Update product name across all records
  const trpcClient = useTRPCClient();
  const [editingLwin18, setEditingLwin18] = useState<string | null>(null);

  const { mutate: updateProductName } = useMutation({
    ...api.wms.admin.stock.updateProductName.mutationOptions(),
    onSuccess: () => {
      setEditingLwin18(null);
      toast.success('Product name updated');
      void queryClient.refetchQueries({ type: 'active' });
    },
    onError: (err, variables) => {
      // Reopen the editor so the typed name is not lost
      setEditingLwin18(variables.lwin18);
      toast.error(`Product name not updated: ${err.message}`);
    },
  });

  const handleEditName = useCallback(
    (lwin18: string, productName: string, producer: string | null) => {
      setEditingLwin18(`saving:${lwin18}`);
      // Success is only reported once the server confirms it; the toast used
      // to fire on a timer whether or not the rename worked
      updateProductName({ lwin18, productName, producer });
    },
    [updateProductName],
  );

  // Search & filters
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  // Seed the search from a ?q= param (e.g. arriving via the ⌘K command palette).
  const searchParams = useSearchParams();
  useEffect(() => {
    const q = searchParams.get('q');
    if (q) {
      setSearch(q);
      setDebouncedSearch(q);
    }
    // Only on first mount / param change — user edits take over afterwards.
  }, [searchParams]);
  const [ownerId, setOwnerId] = useState<string>('');
  const [vintageFrom, setVintageFrom] = useState('');
  const [vintageTo, setVintageTo] = useState('');
  const [quickFilter, setQuickFilter] = useState<QuickFilter>('all');
  const [showValueDetail, setShowValueDetail] = useState(false);
  /**
   * Whether wine names are shown in full.
   *
   * Clipping hides the part that tells two wines apart — two Masseria Alfano
   * rows read identically to the pixel and differ only past the ellipsis. Off
   * by default because the table is wide, remembered because whoever needs it
   * needs it every time.
   */
  const [fullNames, setFullNames] = useState(false);

  useEffect(() => {
    setFullNames(localStorage.getItem('se-full-names') === '1');
  }, []);

  useEffect(() => {
    localStorage.setItem('se-full-names', fullNames ? '1' : '0');
  }, [fullNames]);
  const [showZeroQty, setShowZeroQty] = useState(false);
  const [addingStock, setAddingStock] = useState(false);
  const [category, setCategory] = useState<CategoryFilter | undefined>('Wine');
  const [sortBy, setSortBy] = useState<SortField>('totalCases');
  const [sortOrder, setSortOrder] = useState<SortOrder>('desc');
  const [page, setPage] = useState(0);
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(50);
  const [isExporting, setIsExporting] = useState(false);

  // Persisted preferences
  const [density, setDensity] = useState<RowDensity>(() =>
    loadPreference('se-density', 'normal'),
  );
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>(
    () => ({
      ...DEFAULT_COLUMNS,
      ...loadPreference('se-columns', DEFAULT_COLUMNS),
    }),
  );

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  // Reset page on filter change
  useEffect(() => {
    setPage(0);
  }, [
    ownerId,
    vintageFrom,
    vintageTo,
    sortBy,
    sortOrder,
    quickFilter,
    category,
    showZeroQty,
  ]);

  // Persist preferences
  useEffect(() => {
    savePreference('se-density', density);
  }, [density]);
  useEffect(() => {
    savePreference('se-columns', visibleColumns);
  }, [visibleColumns]);

  const isInboundView = quickFilter === 'inbound';

  // Clear category when entering inbound view (items may not have HS codes yet)
  useEffect(() => {
    if (isInboundView) {
      setCategory(undefined);
    }
  }, [isInboundView]);

  // Map sort fields for inbound view
  const inboundSortBy =
    sortBy === 'totalCases'
      ? ('expectedCases' as const)
      : sortBy === 'receivedAt'
        ? ('eta' as const)
        : (sortBy as 'productName' | 'vintage');

  // Fetch stock data (disabled when viewing inbound)
  const { data: stockData, isLoading } = useQuery({
    ...api.wms.admin.stock.getByProduct.queryOptions({
      search: debouncedSearch || undefined,
      ownerId: ownerId || undefined,
      category: category || undefined,
      includeZeroQty: showZeroQty || undefined,
      quickFilter:
        quickFilter !== 'all' && quickFilter !== 'inbound'
          ? quickFilter
          : undefined,
      vintageFrom: vintageFrom ? Number(vintageFrom) : undefined,
      vintageTo: vintageTo ? Number(vintageTo) : undefined,
      sortBy,
      sortOrder,
      limit,
      offset: page * limit,
    }),
    enabled: !isInboundView,
  });

  // Fetch inbound stock data (only when inbound filter active)
  const { data: inboundData, isLoading: isLoadingInbound } = useQuery({
    ...api.wms.admin.stock.getInbound.queryOptions({
      search: debouncedSearch || undefined,
      category: undefined,
      sortBy: inboundSortBy,
      sortOrder,
      limit,
      offset: page * limit,
    }),
    enabled: isInboundView,
  });

  // Fetch overview for KPI cards (scoped to the selected owner)
  const { data: overview } = useQuery({
    ...api.wms.admin.stock.getOverview.queryOptions({
      ownerId: ownerId || undefined,
    }),
  });

  // Stock whose pack contradicts its own LWIN. Picking uses the row's pack, so
  // this is the reading that decides how many cases get cracked.
  const { data: packMismatches } = useQuery(
    api.wms.admin.stock.findPackMismatches.queryOptions(),
  );

  // Each wine's colour, from Liv-ex or as set by staff, and the wines without
  // one, which are set from the list below once and then stay set
  const { data: colourData, refetch: refetchColours } = useQuery(
    api.wms.admin.stock.colours.queryOptions(),
  );
  const [showMissingColours, setShowMissingColours] = useState(false);
  const { mutate: setWineColour, isPending: isSettingColour } = useMutation({
    ...api.wms.admin.stock.setColour.mutationOptions(),
    onSuccess: () => void refetchColours(),
    onError: (err) => toast.error(`Colour not saved: ${err.message}`),
  });

  /**
   * What a repacked row is missing, counted before anything is written.
   *
   * Shown only when there is something to fill, so it disappears once done
   * rather than becoming another permanent banner.
   */
  const { data: backfillPreview, refetch: refetchBackfill } = useQuery({
    queryKey: ['stock-backfill-preview'],
    queryFn: () =>
      trpcClient.wms.admin.stock.backfillDetails.mutate({ dryRun: true }),
  });

  const { mutate: backfillDetails, isPending: isBackfilling } = useMutation({
    ...api.wms.admin.stock.backfillDetails.mutationOptions(),
    onSuccess: (r) => {
      toast.success(
        `Filled ${r.producers} producer${r.producers === 1 ? '' : 's'} and ${r.boes} re-export BOE${r.boes === 1 ? '' : 's'}`,
      );
      void refetchBackfill();
      void queryClient.invalidateQueries();
    },
    onError: (error) => toast.error(`Could not fill: ${error.message}`),
  });

  // Lookalike wines in stock (near-identical names) → flag rows so they're
  // reviewed before a picking mix-up (the Talenti vs Talenti Piero trap).
  const { data: lookalikeData } = useQuery({
    ...api.wms.admin.stock.lookalikes.queryOptions(),
    staleTime: 5 * 60 * 1000,
  });

  // Fetch owners for filter dropdown
  const { data: ownerData } = useQuery({
    ...api.wms.admin.stock.getByOwner.queryOptions({}),
  });

  const owners = useMemo(() => {
    if (!ownerData || !('owners' in ownerData)) return [];
    return ownerData.owners;
  }, [ownerData]);

  const products = useMemo(() => stockData?.products ?? [], [stockData]);

  // Fetch bulk import prices for visible products
  const visibleLwin18s = useMemo(
    () => products.map((p) => p.lwin18),
    [products],
  );
  const { data: bulkPricing } = useQuery({
    ...api.wms.admin.stock.pricing.getBulk.queryOptions({
      lwin18s: visibleLwin18s,
    }),
    enabled: visibleLwin18s.length > 0 && !isInboundView,
  });

  // Set import price mutation
  const { mutate: setImportPrice } = useMutation({
    ...api.wms.admin.stock.pricing.setImportPrice.mutationOptions(),
    onSettled: () => {
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.pricing.getBulk.queryKey(),
      });
    },
    onSuccess: () => {
      toast.success('Import price updated');
    },
    onError: (err) => {
      console.error('setImportPrice error:', err);
      toast.error(`Price update error: ${err.message}`);
    },
  });

  const handleSetImportPrice = useCallback(
    (lwin18: string, price: number) => {
      setImportPrice({ lwin18, importPricePerBottle: price, source: 'manual' });
    },
    [setImportPrice],
  );

  // Partners list for ownership transfer dropdown
  const { data: partnersData } = useQuery({
    ...api.partners.list.queryOptions(),
  });
  const partnersList = useMemo(() => partnersData ?? [], [partnersData]);

  // Transfer ownership mutation
  const { mutate: transferOwnership, isPending: isTransferring } = useMutation({
    ...api.wms.admin.ownership.transfer.mutationOptions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.getByProduct.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.getByOwner.queryKey(),
      });
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.getOverview.queryKey(),
      });
      toast.success('Ownership transferred');
    },
    onError: (err) => {
      toast.error(`Transfer failed: ${err.message}`);
    },
  });

  const handleTransferOwnership = useCallback(
    (
      stockId: string,
      newOwnerId: string,
      quantityCases: number,
      notes?: string,
      putOnSale?: boolean,
    ) => {
      transferOwnership({
        stockId,
        newOwnerId,
        quantityCases,
        notes,
        putOnSale,
      });
    },
    [transferOwnership],
  );

  const inboundProducts = useMemo(
    () => (inboundData?.products ?? []) as InboundProduct[],
    [inboundData],
  );
  const totalCount = isInboundView
    ? (inboundData?.pagination?.total ?? 0)
    : (stockData?.pagination?.total ?? 0);
  const totalPages = Math.ceil(totalCount / limit);
  const activeLoading = isInboundView ? isLoadingInbound : isLoading;

  // Composite key for rows: lwin18 + caseConfig to distinguish pack sizes
  const rowKey = useCallback(
    (product: { lwin18: string; caseConfig: number | null }) =>
      `${product.lwin18}-${product.caseConfig ?? 0}`,
    [],
  );

  // Toggle row expansion
  const toggleRow = useCallback((key: string) => {
    setExpandedRows((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }, []);

  // Sort handler
  const handleSort = useCallback(
    (field: SortField) => {
      if (sortBy === field) {
        setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortBy(field);
        setSortOrder(field === 'productName' ? 'asc' : 'desc');
      }
    },
    [sortBy],
  );

  // Excel export — fetches ALL pages for the current filters (not just this page)
  const handleExport = useCallback(async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      // Inbound: wine on shipments not yet received, from its own query
      if (isInboundView) {
        const inbound: InboundExportProduct[] = [];
        for (let offset = 0; offset < 20000; offset += 200) {
          const res = await trpcClient.wms.admin.stock.getInbound.query({
            search: debouncedSearch || undefined,
            sortBy: inboundSortBy,
            sortOrder,
            limit: 200,
            offset,
          });
          inbound.push(...(res.products as InboundExportProduct[]));
          if (!res.pagination.hasMore) break;
        }

        if (!inbound.length) {
          toast.info('No inbound stock matches the current search');
          return;
        }

        exportInboundToExcel(inbound);
        toast.success(`Exported ${inbound.length} inbound products to Excel`);
        return;
      }

      const baseInput = {
        search: debouncedSearch || undefined,
        ownerId: ownerId || undefined,
        category: category || undefined,
        includeZeroQty: showZeroQty || undefined,
        quickFilter:
          quickFilter !== 'all'
            ? quickFilter
            : undefined,
        vintageFrom: vintageFrom ? Number(vintageFrom) : undefined,
        vintageTo: vintageTo ? Number(vintageTo) : undefined,
        sortBy,
        sortOrder,
      };

      // Page through all matching products (server caps limit at 200)
      const pageSize = 200;
      const allProducts: StockExportProduct[] = [];
      for (let offset = 0; offset < 20000; offset += pageSize) {
        const res = await trpcClient.wms.admin.stock.getByProduct.query({
          ...baseInput,
          limit: pageSize,
          offset,
        });
        allProducts.push(...res.products);
        if (!res.pagination.hasMore) break;
      }

      if (!allProducts.length) {
        toast.info('No stock matches the current filters');
        return;
      }

      // Fetch import prices for all exported products (chunked)
      const priceMap: Record<string, { importPricePerBottle: number }> = {};
      const lwin18s = [...new Set(allProducts.map((p) => p.lwin18))];
      for (let i = 0; i < lwin18s.length; i += 200) {
        const chunk = lwin18s.slice(i, i + 200);
        const partial = await trpcClient.wms.admin.stock.pricing.getBulk.query({
          lwin18s: chunk,
        });
        Object.assign(priceMap, partial);
      }

      const label =
        owners.find((o) => o.ownerId === ownerId)?.ownerName ??
        category ??
        undefined;
      exportStockToExcel(allProducts, { priceMap, label });
      toast.success(`Exported ${allProducts.length} products to Excel`);
    } catch (err) {
      console.error('Stock Excel export failed', { err });
      toast.error('Export failed — please try again');
    } finally {
      setIsExporting(false);
    }
  }, [
    isExporting,
    isInboundView,
    inboundSortBy,
    debouncedSearch,
    ownerId,
    category,
    showZeroQty,
    quickFilter,
    vintageFrom,
    vintageTo,
    sortBy,
    sortOrder,
    trpcClient,
    owners,
  ]);

  // Clear all filters
  const clearFilters = useCallback(() => {
    setSearch('');
    setDebouncedSearch('');
    setOwnerId('');
    setCategory('Wine');
    setVintageFrom('');
    setVintageTo('');
    setQuickFilter('all');
    setShowZeroQty(false);
    setSortBy('totalCases');
    setSortOrder('desc');
    setPage(0);
  }, []);

  // Print labels handler — pallet storage uses 4x6" pallet labels, shelf/other uses 4x2" case labels
  const handlePrintLabels = useCallback(
    async (
      product: ProductRowProps['product'],
      loc: ProductRowProps['product']['locations'][number],
      qty: number,
    ) => {
      const packSize = `${product.caseConfig ?? 12}x${product.bottleSize ?? '75cl'}`;
      const ownerText = await labelOwner({
        id: loc.ownerId,
        name: loc.ownerName,
      });

      if (loc.storageMethod === 'pallet') {
        const zpl = Array.from({ length: qty }, () =>
          generateStockPalletLabelZpl({
            productName: product.productName,
            producer: product.producer ?? undefined,
            lwin18: product.lwin18,
            packSize,
            vintage: product.vintage ?? undefined,
            ownerName: ownerText ?? '-',
            quantityCases: loc.quantityCases,
            caseConfig: product.caseConfig,
            lotNumber: loc.lotNumber ?? undefined,
          }),
        ).join('\n');
        const success = await print(zpl, '4x6');
        if (success) {
          toast.success(
            `Printing ${qty} pallet label${qty !== 1 ? 's' : ''} for ${product.productName}`,
          );
        } else {
          toast.error('Print failed — check printer connection');
        }
      } else {
        const labels: LabelData[] = Array.from({ length: qty }, () => ({
          barcode: product.lwin18,
          productName: product.productName,
          producer: product.producer ?? undefined,
          lwin18: product.lwin18,
          packSize,
          vintage: product.vintage ?? undefined,
          locationCode: loc.locationCode,
          owner: ownerText,
          lotNumber: loc.lotNumber ?? undefined,
          showBarcode: true,
        }));
        const zpl = generateBatchLabelsZpl(labels);
        const success = await print(zpl, '4x2');
        if (success) {
          toast.success(
            `Printing ${qty} label${qty !== 1 ? 's' : ''} for ${product.productName}`,
          );
        } else {
          toast.error('Print failed — check printer connection');
        }
      }
    },
    [print, labelOwner],
  );

  const hasActiveFilters =
    debouncedSearch ||
    ownerId ||
    vintageFrom ||
    vintageTo ||
    quickFilter !== 'all' ||
    showZeroQty;

  // Find the selected owner name for filter chips
  const selectedOwnerName = useMemo(() => {
    if (!ownerId) return '';
    return owners.find((o) => o.ownerId === ownerId)?.ownerName ?? '';
  }, [ownerId, owners]);

  const renderSortIcon = (field: SortField) => {
    if (sortBy !== field) return null;
    return sortOrder === 'asc' ? (
      <IconSortAscending className="h-3.5 w-3.5" />
    ) : (
      <IconSortDescending className="h-3.5 w-3.5" />
    );
  };

  const thBase =
    'text-xs font-medium uppercase tracking-wider text-text-muted cursor-pointer select-none transition-colors hover:text-text-primary';
  const dc = DENSITY_CLASSES[density];

  // Quick filter definitions
  const quickFilters: { key: QuickFilter; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'inbound', label: 'Inbound' },
    { key: 'lowStock', label: 'Low Stock' },
    { key: 'reserved', label: 'Reserved' },
    { key: 'expiring', label: 'Expiring' },
    { key: 'ownStock', label: 'C&C Only' },
    { key: 'consignment', label: 'Consignment' },
  ];

  // Compute col count for colSpan
  const visibleColCount =
    2 + Object.values(visibleColumns).filter(Boolean).length;

  return (
    <div className="container mx-auto max-w-[2000px] px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-5">
        {/* Header */}
        <AdminPageHeader
          title="Stock Explorer"
          description="Full warehouse inventory — search, filter, analyze, and export"
          actions={
            <>
              {/* Wine that missed receiving, booked in on the day it arrived */}
              <Button
                variant={addingStock ? 'outline' : 'default'}
                size="sm"
                onClick={() => setAddingStock((v) => !v)}
              >
                <IconPlus className="h-4 w-4" />
                {addingStock ? 'Cancel' : 'Add to stock'}
              </Button>

              {/* Density toggle */}
              <div className="border-border-muted flex items-center rounded-lg border">
                {(['compact', 'normal', 'relaxed'] as RowDensity[]).map((d) => (
                  <button
                    key={d}
                    onClick={() => setDensity(d)}
                    className={`px-3 py-2 transition-colors ${
                      density === d
                        ? 'bg-text-primary/10 text-text-primary'
                        : 'text-text-muted hover:text-text-primary'
                    }`}
                    title={`${d} density`}
                  >
                    <IconLayoutRows
                      className="h-4 w-4"
                      strokeWidth={
                        d === 'compact' ? 2.5 : d === 'normal' ? 2 : 1.5
                      }
                    />
                  </button>
                ))}
              </div>

              {/* Column toggle */}
              <ColumnToggle
                columns={visibleColumns}
                onChange={setVisibleColumns}
              />

              {/* Export — all filtered rows to Excel */}
              <Button
                variant="outline"
                size="sm"
                onClick={handleExport}
                disabled={
                  isExporting ||
                  (isInboundView
                    ? !inboundProducts.length
                    : !products.length && !showZeroQty)
                }
                title={
                  isInboundView
                    ? 'Export all inbound rows to Excel'
                    : 'Export all filtered rows to Excel'
                }
              >
                {isExporting ? (
                  <IconLoader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <IconDownload className="h-4 w-4" />
                )}
                {isExporting ? 'Exporting…' : 'Export Excel'}
              </Button>
            </>
          }
        />

        {addingStock && <AddToStockPanel onClose={() => setAddingStock(false)} />}

        {/*
          Details a repacked row never inherited.

          Read-time fallbacks fix a screen; these two have to be in the data. A
          re-export BOE is a customs record and belongs on the row that clears,
          not derived for a display; a producer that only exists at read time is
          absent from every export and every downstream system.
        */}
        {backfillPreview && (backfillPreview.producers > 0 || backfillPreview.boes > 0) && (
          <div className="rounded-xl border border-blue-300 bg-blue-50 px-4 py-3 dark:border-blue-800 dark:bg-blue-900/20">
            <p className="text-sm font-semibold text-blue-800 dark:text-blue-300">
              {backfillPreview.producers > 0
                ? `${backfillPreview.producers} row${backfillPreview.producers === 1 ? '' : 's'} with no producer`
                : ''}
              {backfillPreview.producers > 0 && backfillPreview.boes > 0 ? ' · ' : ''}
              {backfillPreview.boes > 0
                ? `${backfillPreview.boes} with no re-export BOE`
                : ''}
            </p>
            <p className="mt-1 text-xs text-blue-700 dark:text-blue-400">
              Repacked stock inherits only what the case it came from carried.
              These can be filled from the wine&rsquo;s own LWIN record and from
              the shipment they arrived on — nothing is invented, and only blanks
              are touched.
            </p>
            <button
              type="button"
              onClick={() => backfillDetails({ dryRun: false })}
              disabled={isBackfilling}
              className="mt-2 rounded bg-blue-600 px-3 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {isBackfilling ? 'Filling…' : 'Fill them in'}
            </button>
          </div>
        )}

        {/* A stock row's LWIN states the pack in its own digits, so it can be
            checked against the row. When they disagree the pick engine cracks
            the wrong number of cases and the order ships short — which is what
            this whole sweep started from. */}
        {colourData && colourData.missing.length > 0 && (
          <div className="rounded-xl border border-border-muted bg-fill-muted/40 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-text-primary">
                  {colourData.missing.length} wine
                  {colourData.missing.length === 1 ? ' has' : 's have'} no colour
                </p>
                <p className="mt-0.5 text-xs text-text-muted">
                  Liv-ex does not give one (our own codes, mixed cases). Set it once
                  and it holds for every vintage and size of the wine.
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowMissingColours((open) => !open)}
              >
                <ButtonContent>{showMissingColours ? 'Hide' : 'Set colours'}</ButtonContent>
              </Button>
            </div>
            {showMissingColours && (
              <div className="mt-2 max-h-80 space-y-1 overflow-auto">
                {colourData.missing.map((wine) => (
                  <div
                    key={wine.lwin7}
                    className="flex flex-wrap items-center justify-between gap-2 border-t border-border-muted py-1.5 text-xs first:border-t-0"
                  >
                    <div className="min-w-0">
                      <span className="font-medium">{wine.productName}</span>
                      <span className="ml-1 font-mono text-text-muted">{wine.lwin7}</span>
                      {wine.livexName && wine.livexName !== wine.productName ? (
                        <span className="block text-text-muted">Liv-ex: {wine.livexName}</span>
                      ) : null}
                    </div>
                    <div className="flex flex-none flex-wrap gap-1">
                      {WINE_COLOURS.map((colour) => (
                        <button
                          key={colour}
                          type="button"
                          disabled={isSettingColour}
                          onClick={() => setWineColour({ lwin7: wine.lwin7, colour })}
                          className="rounded-full border border-border-muted px-2 py-0.5 text-[11px] hover:border-text-muted disabled:opacity-50"
                        >
                          {WINE_COLOUR_LABELS[colour]}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {packMismatches && packMismatches.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-900/20">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">
              {packMismatches.length} stock row
              {packMismatches.length === 1 ? ' disagrees with its' : 's disagree with their'} own
              LWIN
            </p>
            <p className="mt-0.5 text-xs text-text-muted">
              Picking uses the row&rsquo;s pack, so where it is wrong the order
              ships short or long. Correct the pack on the row, or the LWIN,
              against what is physically in the bay.
            </p>
            <div className="mt-2 max-h-60 space-y-1 overflow-auto">
              {packMismatches.slice(0, 25).map((row) => (
                <div
                  key={row.stockId}
                  className="flex items-start justify-between gap-3 border-t border-amber-200/60 py-1.5 text-xs first:border-t-0 dark:border-amber-800/40"
                >
                  <div className="min-w-0">
                    <span className="font-medium">{row.productName}</span>
                    <span className="text-text-muted ml-1 font-mono">
                      {row.lwin18}
                    </span>
                    {row.locationCode ? (
                      <span className="text-text-muted ml-1 font-mono">
                        @ {row.locationCode}
                      </span>
                    ) : null}
                    <span className="block text-amber-700 dark:text-amber-400">
                      {row.differs.join(' · ')}
                      {row.bottlesByRow !== row.bottlesByLwin
                        ? ` — ${row.bottlesByRow} bottles by the row, ${row.bottlesByLwin} by the LWIN`
                        : ''}
                    </span>
                  </div>
                  {/*
                    Two ways out, both stated as an outcome rather than a
                    mechanism. Listing the faults without a way to act on them
                    meant finding each wine by hand and re-entering a pack it
                    already had — which is why these sat here.
                  */}
                  {/* Only a pack disagreement has these two ways out */}
                  {row.caseConfig && row.caseConfig !== row.lwinPack ? (
                    <div className="flex flex-none gap-1">
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={isCorrectingPack}
                        title={`Rewrite the LWIN to ${row.caseConfig}-pack. Use when the bay really holds ${row.bottlesByRow} bottle${row.bottlesByRow === 1 ? '' : 's'}.`}
                        onClick={() =>
                          handleCorrectPack(
                            row.stockId,
                            row.caseConfig as number,
                            `Pack mismatch: LWIN said ${row.lwinPack}, bay holds ${row.caseConfig} to a case`,
                          )
                        }
                      >
                        Keep {row.caseConfig}×
                      </Button>
                      <Button
                        variant="outline"
                        size="xs"
                        disabled={isCorrectingPack}
                        title={`Set the row to ${row.lwinPack}-pack. Use when the bay really holds ${row.bottlesByLwin} bottles.`}
                        onClick={() =>
                          handleCorrectPack(
                            row.stockId,
                            row.lwinPack as number,
                            `Pack mismatch: row said ${row.caseConfig}, bay holds ${row.lwinPack} to a case`,
                          )
                        }
                      >
                        Use {row.lwinPack}×
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Stock checker: what it fixed overnight and what needs a decision */}
        <StockChecksCard />

        {/* KPI Cards */}
        {overview && (
          <>
            <div
              className={`grid grid-cols-3 gap-2.5 sm:grid-cols-4 ${overview.inbound.cases > 0 ? 'lg:grid-cols-9' : 'lg:grid-cols-8'}`}
            >
              {/* Total Stock */}
              <div className="to-background-primary rounded-xl border border-blue-100 bg-gradient-to-b from-blue-50/40 px-3 py-2.5 text-center shadow-sm">
                <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-blue-100/70 text-blue-500">
                  <IconPackage size={13} />
                </div>
                <div className="text-lg font-bold leading-tight">
                  {(
                    overview.summary.fullCases ?? overview.summary.totalCases
                  ).toLocaleString()}
                </div>
                <div className="text-text-muted text-[11px]">Cases</div>
                <div className="text-text-muted text-[10px]">
                  {(overview.summary.singleBottles ?? 0) > 0
                    ? `+${overview.summary.singleBottles?.toLocaleString()} single btl`
                    : `${overview.summary.uniqueProducts} products`}
                </div>
              </div>

              {/* Total Bottles */}
              <div className="to-background-primary rounded-xl border border-indigo-100 bg-gradient-to-b from-indigo-50/40 px-3 py-2.5 text-center shadow-sm">
                <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-indigo-100/70 text-indigo-500">
                  <IconTags size={13} />
                </div>
                <div className="text-lg font-bold leading-tight">
                  {overview.summary.totalBottles.toLocaleString()}
                </div>
                <div className="text-text-muted text-[11px]">Items</div>
              </div>

              {/* Available */}
              <div className="to-background-primary rounded-xl border border-emerald-100 bg-gradient-to-b from-emerald-50/40 px-3 py-2.5 text-center shadow-sm">
                <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-emerald-100/70 text-emerald-500">
                  <IconCircleCheck size={13} />
                </div>
                <div className="text-lg font-bold leading-tight text-emerald-600">
                  {overview.summary.availableCases.toLocaleString()}
                </div>
                <div className="text-text-muted text-[11px]">Available</div>
                <div className="text-text-muted text-[10px]">
                  {overview.summary.totalCases > 0
                    ? `${Math.round((overview.summary.availableCases / overview.summary.totalCases) * 100)}%`
                    : '—'}
                </div>
              </div>

              {/* Reserved */}
              <div className="to-background-primary rounded-xl border border-amber-100 bg-gradient-to-b from-amber-50/40 px-3 py-2.5 text-center shadow-sm">
                <div
                  className={`mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md ${
                    overview.summary.reservedCases > 0
                      ? 'bg-amber-100/70 text-amber-500'
                      : 'bg-surface-muted text-text-muted'
                  }`}
                >
                  <IconLock size={13} />
                </div>
                <div
                  className={`text-lg font-bold leading-tight ${overview.summary.reservedCases > 0 ? 'text-amber-600' : ''}`}
                >
                  {overview.summary.reservedCases.toLocaleString()}
                </div>
                <div className="text-text-muted text-[11px]">Reserved</div>
                <div className="text-text-muted text-[10px]">
                  {overview.summary.reservedCases > 0 ? 'Allocated' : 'None'}
                </div>
              </div>

              {/* Utilization */}
              <div className="to-background-primary rounded-xl border border-purple-100 bg-gradient-to-b from-purple-50/40 px-3 py-2.5 text-center shadow-sm">
                <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-purple-100/70 text-purple-500">
                  <IconBuildingWarehouse size={13} />
                </div>
                <div className="text-lg font-bold leading-tight">
                  {overview.locations.utilizationPercent}%
                </div>
                <div className="text-text-muted text-[11px]">Utilization</div>
                <div className="mt-1 flex items-center gap-1.5">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-purple-100">
                    <div
                      className="h-full rounded-full bg-purple-500 transition-all"
                      style={{
                        width: `${overview.locations.utilizationPercent}%`,
                      }}
                    />
                  </div>
                  <span className="text-text-muted text-[10px] tabular-nums">
                    {overview.locations.occupied}/{overview.locations.active}
                  </span>
                </div>
              </div>

              {/* Movements */}
              <div className="to-background-primary rounded-xl border border-cyan-100 bg-gradient-to-b from-cyan-50/40 px-3 py-2.5 text-center shadow-sm">
                <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-cyan-100/70 text-cyan-500">
                  <IconArrowsExchange size={13} />
                </div>
                <div className="text-lg font-bold leading-tight">
                  {overview.movements.last7Days}
                </div>
                <div className="text-text-muted text-[11px]">Moves (7d)</div>
                <div className="text-text-muted text-[10px]">
                  {overview.movements.last24Hours} (24h)
                </div>
              </div>

              {/* Owners */}
              <div className="to-background-primary rounded-xl border border-rose-100 bg-gradient-to-b from-rose-50/40 px-3 py-2.5 text-center shadow-sm">
                <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-rose-100/70 text-rose-500">
                  <IconUsers size={13} />
                </div>
                <div className="text-lg font-bold leading-tight">
                  {overview.summary.uniqueOwners}
                </div>
                <div className="text-text-muted text-[11px]">Owners</div>
                <div className="text-text-muted truncate text-[10px]">
                  {overview.topOwners[0]
                    ? `${overview.topOwners[0].ownerName}: ${overview.topOwners[0].totalCases}`
                    : '—'}
                </div>
              </div>

              {/* Value */}
              <button
                onClick={() => setShowValueDetail((v) => !v)}
                title="Click for cost / in-bond / PC value breakdown"
                className={`rounded-xl border px-3 py-2.5 text-center shadow-sm transition-colors ${
                  showValueDetail
                    ? 'border-green-300 bg-green-50 ring-1 ring-green-200'
                    : 'to-background-primary border-green-100 bg-gradient-to-b from-green-50/40 hover:border-green-200 hover:bg-green-50/50'
                }`}
              >
                <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-green-100/70 text-green-600">
                  <IconCurrencyDollar size={13} />
                </div>
                <div className="text-lg font-bold leading-tight text-green-700">
                  {fmtMoney(overview.valuation.totalValue)}
                </div>
                <div className="text-text-muted text-[11px]">
                  Value{ownerId ? ' · owner' : ''}
                </div>
                {overview.inbound.value > 0 && (
                  <div className="text-[10px] font-medium text-blue-500">
                    +{fmtMoney(overview.inbound.value)} inbound
                  </div>
                )}
                <div className="text-text-muted text-[10px]">
                  {overview.valuation.pricedProducts}/
                  {overview.valuation.totalProducts} priced
                </div>
              </button>

              {/* Inbound */}
              {overview.inbound.cases > 0 && (
                <button
                  onClick={() =>
                    setQuickFilter(isInboundView ? 'all' : 'inbound')
                  }
                  className={`rounded-xl border px-3 py-2.5 text-center shadow-sm transition-colors ${
                    isInboundView
                      ? 'border-blue-300 bg-blue-50 ring-1 ring-blue-200'
                      : 'to-background-primary border-blue-100 bg-gradient-to-b from-blue-50/40 hover:border-blue-200 hover:bg-blue-50/50'
                  }`}
                >
                  <div className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-md bg-blue-100/70 text-blue-500">
                    <IconShip size={13} />
                  </div>
                  <div className="text-lg font-bold leading-tight text-blue-600">
                    {overview.inbound.cases.toLocaleString()}
                  </div>
                  <div className="text-text-muted text-[11px]">Inbound</div>
                  <div className="text-text-muted text-[10px]">
                    {overview.inbound.shipments} shipment
                    {overview.inbound.shipments !== 1 ? 's' : ''}
                  </div>
                  {overview.inbound.value > 0 && (
                    <div className="text-[10px] font-medium text-blue-500">
                      {fmtMoney(overview.inbound.value)}
                    </div>
                  )}
                </button>
              )}
            </div>

            {/* Value breakdown panel */}
            {showValueDetail && (
              <div className="border-border-muted bg-surface-primary rounded-xl border p-4 shadow-sm">
                <div className="mb-3 flex items-center justify-between">
                  <div className="text-text-primary text-sm font-semibold">
                    Stock Value Breakdown{ownerId ? ' · selected owner' : ''}
                  </div>
                  <button
                    onClick={() => setShowValueDetail(false)}
                    className="text-text-muted hover:text-text-primary text-xs"
                  >
                    Close
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {[
                    {
                      label: 'Cost (landed)',
                      v: overview.valuation.costValue,
                      c: 'text-text-primary',
                    },
                    {
                      label: 'In-Bond (B2B)',
                      v: overview.valuation.inBondValue,
                      c: 'text-blue-600',
                    },
                    {
                      label: 'Private Client',
                      v: overview.valuation.pcValue,
                      c: 'text-violet-600',
                    },
                    {
                      label: 'Inbound (in-transit)',
                      v: overview.inbound.value,
                      c: 'text-sky-500',
                    },
                    {
                      label: 'Total incl. inbound',
                      v: overview.valuation.costValue + overview.inbound.value,
                      c: 'text-green-700',
                    },
                  ].map((t) => (
                    <div
                      key={t.label}
                      className="border-border-muted bg-background-primary rounded-lg border px-3 py-2"
                    >
                      <div
                        className={`text-base font-bold tabular-nums ${t.c}`}
                      >
                        {fmtMoney(t.v)}
                      </div>
                      <div className="text-text-muted text-[10px]">
                        {t.label}
                      </div>
                    </div>
                  ))}
                </div>
                {overview.valuation.byCategory.length > 0 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-border-muted text-text-muted border-b text-left">
                          <th className="py-1 font-medium">Category</th>
                          <th className="py-1 text-right font-medium">
                            Products
                          </th>
                          <th className="py-1 text-right font-medium">Cases</th>
                          <th className="py-1 text-right font-medium">Cost</th>
                          <th className="py-1 text-right font-medium">
                            In-Bond
                          </th>
                          <th className="py-1 text-right font-medium">PC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-border-muted divide-y">
                        {overview.valuation.byCategory.map((c) => (
                          <tr key={c.category}>
                            <td className="py-1">{c.category}</td>
                            <td className="py-1 text-right tabular-nums">
                              {c.products.toLocaleString()}
                            </td>
                            <td className="py-1 text-right tabular-nums">
                              {c.cases.toLocaleString()}
                            </td>
                            <td className="py-1 text-right tabular-nums">
                              {fmtMoney(c.costValue)}
                            </td>
                            <td className="py-1 text-right tabular-nums text-blue-600">
                              {fmtMoney(c.inBondValue)}
                            </td>
                            <td className="py-1 text-right tabular-nums text-violet-600">
                              {fmtMoney(c.pcValue)}
                            </td>
                          </tr>
                        ))}
                        <tr className="font-semibold">
                          <td className="py-1">All categories</td>
                          <td className="py-1 text-right tabular-nums">
                            {overview.valuation.byCategory
                              .reduce((n, c) => n + c.products, 0)
                              .toLocaleString()}
                          </td>
                          <td className="py-1 text-right tabular-nums">
                            {overview.valuation.byCategory
                              .reduce((n, c) => n + c.cases, 0)
                              .toLocaleString()}
                          </td>
                          <td className="py-1 text-right tabular-nums">
                            {fmtMoney(overview.valuation.costValue)}
                          </td>
                          <td className="py-1 text-right tabular-nums text-blue-600">
                            {fmtMoney(overview.valuation.inBondValue)}
                          </td>
                          <td className="py-1 text-right tabular-nums text-violet-600">
                            {fmtMoney(overview.valuation.pcValue)}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
                {overview.valuation.byOwner.length > 1 && (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-border-muted text-text-muted border-b text-left">
                          <th className="py-1 font-medium">Owner</th>
                          <th className="py-1 text-right font-medium">Cases</th>
                          <th className="py-1 text-right font-medium">Cost</th>
                          <th className="py-1 text-right font-medium">
                            In-Bond
                          </th>
                          <th className="py-1 text-right font-medium">PC</th>
                        </tr>
                      </thead>
                      <tbody className="divide-border-muted divide-y">
                        {overview.valuation.byOwner.map((o) => (
                          <tr key={o.ownerId ?? o.ownerName}>
                            <td className="py-1">{o.ownerName ?? 'Unknown'}</td>
                            <td className="py-1 text-right tabular-nums">
                              {o.cases.toLocaleString()}
                            </td>
                            <td className="py-1 text-right tabular-nums">
                              {fmtMoney(o.costValue)}
                            </td>
                            <td className="py-1 text-right tabular-nums text-blue-600">
                              {fmtMoney(o.inBondValue)}
                            </td>
                            <td className="py-1 text-right tabular-nums text-violet-600">
                              {fmtMoney(o.pcValue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Search & Filters */}
        <div className="space-y-3">
          {/* Search - full width on mobile */}
          <div className="relative">
            <IconSearch className="text-text-muted absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product, producer, LWIN18..." aria-label="Search stock"
              className="border-border-primary bg-background-primary text-text-primary placeholder:text-text-muted focus:border-text-primary focus:ring-text-primary w-full rounded-lg border py-2.5 pl-10 pr-4 text-sm focus:outline-none focus:ring-1"
            />
          </div>

          {/* Owner + Vintage row */}
          <div className="flex flex-wrap items-center gap-3">
            {/* Owner filter */}
            <select
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
              className="border-border-primary bg-background-primary text-text-primary focus:border-text-primary flex-1 rounded-lg border px-3 py-2.5 text-sm focus:outline-none sm:flex-none"
            >
              <option value="">All Owners</option>
              {owners.map((o) => (
                <option key={o.ownerId} value={o.ownerId}>
                  {o.ownerName} ({o.totalCases})
                </option>
              ))}
            </select>

            {/* Vintage range */}
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                value={vintageFrom}
                onChange={(e) => setVintageFrom(e.target.value)}
                placeholder="From" aria-label="Vintage from"
                min={1900}
                max={2100}
                className="border-border-primary bg-background-primary text-text-primary placeholder:text-text-muted focus:border-text-primary w-20 rounded-lg border px-3 py-2.5 text-sm focus:outline-none"
              />
              <span className="text-text-muted">—</span>
              <input
                type="number"
                value={vintageTo}
                onChange={(e) => setVintageTo(e.target.value)}
                placeholder="To" aria-label="Vintage to"
                min={1900}
                max={2100}
                className="border-border-primary bg-background-primary text-text-primary placeholder:text-text-muted focus:border-text-primary w-20 rounded-lg border px-3 py-2.5 text-sm focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Category + Quick Filters */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Category pills */}
          {[
            { key: 'Wine' as const, label: 'Wine' },
            { key: 'Spirits' as const, label: 'Spirits' },
            { key: 'RTD' as const, label: 'RTD' },
          ].map((cat) => (
            <button
              key={cat.key}
              onClick={() =>
                setCategory(category === cat.key ? undefined : cat.key)
              }
              className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                category === cat.key
                  ? 'bg-text-primary text-white'
                  : 'bg-surface-muted text-text-secondary hover:bg-fill-primary-hover hover:text-text-primary'
              }`}
            >
              {cat.label}
            </button>
          ))}

          {/* Divider */}
          <div className="bg-border-muted mx-1 h-4 w-px" />

          {/* Quick filters */}
          {quickFilters.map((qf) => (
            <button
              key={qf.key}
              onClick={() => setQuickFilter(qf.key)}
              className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                quickFilter === qf.key
                  ? qf.key === 'inbound'
                    ? 'bg-blue-600 text-white'
                    : 'bg-text-primary text-white'
                  : qf.key === 'inbound'
                    ? 'bg-blue-50 text-blue-600 hover:bg-blue-100'
                    : 'bg-surface-muted text-text-secondary hover:bg-fill-primary-hover hover:text-text-primary'
              }`}
            >
              {qf.label}
            </button>
          ))}

          {/* Divider */}
          <div className="bg-border-muted mx-1 h-4 w-px" />

          {/* Zero qty toggle */}
          <button
            onClick={() => setShowZeroQty((v) => !v)}
            className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              showZeroQty
                ? 'bg-amber-600 text-white'
                : 'bg-surface-muted text-text-secondary hover:bg-fill-primary-hover hover:text-text-primary'
            }`}
          >
            Show 0 Qty
          </button>
        </div>

        {/* Active Filter Chips */}
        {hasActiveFilters && (
          <div className="flex flex-wrap items-center gap-2">
            {debouncedSearch && (
              <span className="border-border-muted bg-background-primary text-text-secondary inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs">
                Search: &ldquo;{debouncedSearch}&rdquo;
                <button
                  onClick={() => {
                    setSearch('');
                    setDebouncedSearch('');
                  }}
                  className="text-text-muted hover:text-text-primary"
                >
                  <IconX className="h-3 w-3" />
                </button>
              </span>
            )}
            {selectedOwnerName && (
              <span className="border-border-muted bg-background-primary text-text-secondary inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs">
                Owner: {selectedOwnerName}
                <button
                  onClick={() => setOwnerId('')}
                  className="text-text-muted hover:text-text-primary"
                >
                  <IconX className="h-3 w-3" />
                </button>
              </span>
            )}
            {(vintageFrom || vintageTo) && (
              <span className="border-border-muted bg-background-primary text-text-secondary inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs">
                Vintage: {vintageFrom || '...'} — {vintageTo || '...'}
                <button
                  onClick={() => {
                    setVintageFrom('');
                    setVintageTo('');
                  }}
                  className="text-text-muted hover:text-text-primary"
                >
                  <IconX className="h-3 w-3" />
                </button>
              </span>
            )}
            {quickFilter !== 'all' && (
              <span className="border-border-muted bg-background-primary text-text-secondary inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs">
                Filter: {quickFilters.find((q) => q.key === quickFilter)?.label}
                <button
                  onClick={() => setQuickFilter('all')}
                  className="text-text-muted hover:text-text-primary"
                >
                  <IconX className="h-3 w-3" />
                </button>
              </span>
            )}
            <button
              onClick={clearFilters}
              className="text-text-muted hover:text-text-primary text-xs font-medium transition-colors"
            >
              Clear all
            </button>
          </div>
        )}

        {/* Results count + pagination info */}
        <div className="text-text-muted flex items-center justify-between text-xs">
          <span>
            {activeLoading ? (
              'Loading...'
            ) : (
              <>
                {totalCount.toLocaleString()} {isInboundView ? 'inbound' : ''}{' '}
                product{totalCount !== 1 ? 's' : ''}
                {debouncedSearch && ` matching "${debouncedSearch}"`}
              </>
            )}
          </span>
          {totalPages > 1 && (
            <span>
              Page {page + 1} of {totalPages}
            </span>
          )}
        </div>

        {/* Table */}
        <Card className="shadow-sm">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className={`w-full ${dc.text}`}>
                <thead className="border-border-muted bg-surface-muted/60 sticky top-0 z-10 border-b">
                  <tr>
                    <th className={`${dc.td} w-8`}>
                      <span className="sr-only">Expand</span>
                    </th>
                    <th
                      className={`${dc.td} text-left ${thBase}`}
                      onClick={() => handleSort('productName')}
                    >
                      <span className="flex items-center gap-1">
                        Product {renderSortIcon('productName')}
                        {/*
                          Names clip to the column, and what gets clipped is
                          often the part that tells two wines apart. This shows
                          them whole; the row grows rather than the name
                          disappearing.
                        */}
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation();
                            setFullNames((value) => !value);
                          }}
                          title={
                            fullNames
                              ? 'Clip long names to the column'
                              : 'Show full names — rows grow to fit'
                          }
                          className={`ml-1 rounded p-0.5 transition-colors ${
                            fullNames
                              ? 'text-text-primary'
                              : 'text-text-muted/50 hover:text-text-primary'
                          }`}
                        >
                          {fullNames ? (
                            <IconArrowsDiagonalMinimize2 className="h-3.5 w-3.5" />
                          ) : (
                            <IconArrowsDiagonal className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </span>
                    </th>
                    {visibleColumns.producer && (
                      <th
                        className={`${dc.td} hidden text-left lg:table-cell ${thBase}`}
                      >
                        Producer
                      </th>
                    )}
                    {visibleColumns.lwin18 && (
                      <th
                        className={`${dc.td} hidden text-left lg:table-cell ${thBase}`}
                      >
                        LWIN18
                      </th>
                    )}
                    {visibleColumns.vintage && (
                      <th
                        className={`${dc.td} text-left ${thBase}`}
                        onClick={() => handleSort('vintage')}
                      >
                        <span className="flex items-center gap-1">
                          Vintage {renderSortIcon('vintage')}
                        </span>
                      </th>
                    )}
                    {visibleColumns.size && (
                      <th
                        className={`${dc.td} hidden text-left xl:table-cell ${thBase}`}
                      >
                        Size
                      </th>
                    )}
                    {visibleColumns.pack && (
                      <th
                        className={`${dc.td} hidden text-left xl:table-cell ${thBase}`}
                      >
                        Pack
                      </th>
                    )}
                    {visibleColumns.cases && (
                      <th
                        className={`${dc.td} text-right ${thBase}`}
                        onClick={() => handleSort('totalCases')}
                      >
                        <span className="flex items-center justify-end gap-1">
                          {isInboundView ? 'Expected' : QTY_HEADING}{' '}
                          {renderSortIcon('totalCases')}
                        </span>
                      </th>
                    )}
                    {visibleColumns.available && (
                      <th className={`${dc.td} text-right ${thBase}`}>
                        {isInboundView ? 'ETA' : 'Avail'}
                      </th>
                    )}
                    {visibleColumns.reserved && (
                      <th
                        className={`${dc.td} text-right ${thBase}`}
                        title={
                          isInboundView
                            ? 'Number of shipments this product is arriving in'
                            : undefined
                        }
                      >
                        {isInboundView ? 'Shipments' : 'Rsvd'}
                      </th>
                    )}
                    {visibleColumns.importPrice && (
                      <th
                        className={`${dc.td} hidden text-right lg:table-cell ${thBase}`}
                      >
                        Import&nbsp;$/btl
                      </th>
                    )}
                    {visibleColumns.importCasePrice && (
                      <th
                        className={`${dc.td} hidden text-right lg:table-cell ${thBase}`}
                      >
                        Import&nbsp;$/case
                      </th>
                    )}
                    {visibleColumns.bottles && (
                      <th
                        className={`${dc.td} hidden text-right md:table-cell ${thBase}`}
                      >
                        Btls
                      </th>
                    )}
                    {visibleColumns.locations && (
                      <th
                        className={`${dc.td} hidden text-right md:table-cell ${thBase}`}
                      >
                        Locs
                      </th>
                    )}
                    {visibleColumns.owners && (
                      <th
                        className={`${dc.td} hidden text-right lg:table-cell ${thBase}`}
                      >
                        Owners
                      </th>
                    )}
                    {visibleColumns.status && (
                      <th
                        className={`${dc.td} hidden text-left lg:table-cell ${thBase}`}
                      >
                        Status
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {activeLoading ? (
                    Array.from({ length: 6 }).map((_, i) => (
                      <SkeletonRow key={i} density={density} />
                    ))
                  ) : isInboundView ? (
                    inboundProducts.length === 0 ? (
                      <tr>
                        <td
                          colSpan={visibleColCount}
                          className="py-20 text-center"
                        >
                          <div className="flex flex-col items-center gap-3">
                            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-blue-50">
                              <IconShip className="h-6 w-6 text-blue-400" />
                            </div>
                            <div>
                              <Typography
                                variant="bodySm"
                                className="font-medium"
                              >
                                No inbound shipments
                              </Typography>
                              <Typography
                                variant="bodyXs"
                                colorRole="muted"
                                className="mt-1"
                              >
                                Items from booked shipments will appear here
                                automatically
                              </Typography>
                            </div>
                            <Link href="/platform/admin/logistics">
                              <Button variant="outline" size="sm">
                                <IconShip className="mr-1 h-4 w-4" />
                                Go to Logistics
                              </Button>
                            </Link>
                          </div>
                        </td>
                      </tr>
                    ) : (
                      inboundProducts.map((product) => {
                        const key = product.groupKey;
                        const isExpanded = expandedRows.has(key);
                        return (
                          <InboundProductRow
                            key={key}
                            product={product}
                            isExpanded={isExpanded}
                            onToggle={() => toggleRow(key)}
                            density={density}
                            fullNames={fullNames}
                          />
                        );
                      })
                    )
                  ) : products.length === 0 ? (
                    <tr>
                      <td
                        colSpan={visibleColCount}
                        className="py-20 text-center"
                      >
                        <div className="flex flex-col items-center gap-3">
                          <div className="bg-surface-muted flex h-12 w-12 items-center justify-center rounded-full">
                            <IconSearch className="text-text-muted h-6 w-6" />
                          </div>
                          <div>
                            <Typography
                              variant="bodySm"
                              className="font-medium"
                            >
                              {hasActiveFilters
                                ? 'No stock matches your filters'
                                : 'No inventory yet'}
                            </Typography>
                            <Typography
                              variant="bodyXs"
                              colorRole="muted"
                              className="mt-1"
                            >
                              {hasActiveFilters
                                ? 'Try adjusting your search or clearing filters'
                                : 'Import stock from Zoho or receive a shipment to get started'}
                            </Typography>
                          </div>
                          {hasActiveFilters ? (
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={clearFilters}
                            >
                              Clear Filters
                            </Button>
                          ) : (
                            <Link href="/platform/admin/wms/receive">
                              <Button colorRole="brand" size="sm">
                                Go to Receiving
                              </Button>
                            </Link>
                          )}
                        </div>
                      </td>
                    </tr>
                  ) : (
                    products.map((product) => {
                      const key = rowKey(product);
                      const isExpanded = expandedRows.has(key);
                      return (
                        <ProductRow
                          key={key}
                          product={product}
                          fullNames={fullNames}
                          colour={colourData?.byLwin7[wineKeyOf(product.lwin18)]}
                          lookalikeTwins={lookalikeData?.byLwin18[
                            product.lwin18
                          ]?.map((t) => t.productName)}
                          isExpanded={isExpanded}
                          onToggle={() => toggleRow(key)}
                          density={density}
                          visibleColumns={visibleColumns}
                          onPrintLabels={handlePrintLabels}
                          onUpdateBoe={handleUpdateBoe}
                          onAdjustStock={handleAdjustStock}
                          onCorrectPack={handleCorrectPack}
                          isCorrectingPack={isCorrectingPack}
                          onEditName={handleEditName}
                          isAdjusting={isAdjustingStock}
                          editingLwin18={editingLwin18}
                          onStartEditName={setEditingLwin18}
                          onCancelEditName={() => setEditingLwin18(null)}
                          importPrice={
                            bulkPricing?.[product.lwin18]
                              ?.importPricePerBottle ?? null
                          }
                          onSetImportPrice={handleSetImportPrice}
                          onTransferOwnership={handleTransferOwnership}
                          isTransferring={isTransferring}
                          partners={partnersList}
                        />
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* Pagination + page size */}
        <div className="flex flex-col items-center gap-3 sm:flex-row sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-text-muted text-sm">Show</span>
            {[50, 100, 200].map((size) => (
              <button
                key={size}
                onClick={() => {
                  setLimit(size);
                  setPage(0);
                }}
                className={`rounded px-3 py-1.5 text-sm font-medium transition-colors ${
                  limit === size
                    ? 'bg-text-primary text-white'
                    : 'bg-fill-secondary text-text-secondary hover:bg-fill-tertiary'
                }`}
              >
                {size}
              </button>
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center gap-1">
              <PaginationButton
                onClick={() => setPage(0)}
                disabled={page === 0}
                icon={<IconChevronsLeft className="h-4 w-4" />}
              />
              <PaginationButton
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                disabled={page === 0}
                icon={<IconChevronLeft className="h-4 w-4" />}
              />
              <span className="text-text-muted px-4 text-sm tabular-nums">
                {page + 1} / {totalPages}
              </span>
              <PaginationButton
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={page >= totalPages - 1}
                icon={<IconChevronRight className="h-4 w-4" />}
              />
              <PaginationButton
                onClick={() => setPage(totalPages - 1)}
                disabled={page >= totalPages - 1}
                icon={<IconChevronsRight className="h-4 w-4" />}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/** Wrap in PrinterProvider since Stock Explorer is outside the WMS layout */
const StockExplorerWithPrinter = () => (
  <PrinterProvider>
    <StockExplorerPage />
  </PrinterProvider>
);

export default StockExplorerWithPrinter;
