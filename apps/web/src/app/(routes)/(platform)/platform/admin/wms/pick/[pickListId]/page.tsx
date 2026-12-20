'use client';

import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDots,
  IconHandStop,
  IconLoader2,
  IconPackage,
  IconPrinter,
  IconRefresh,
  IconTag,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';

import Button from '@/app/_ui/components/Button/Button';
import ButtonContent from '@/app/_ui/components/Button/ButtonContent';
import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import useConfirmDialog from '@/app/_ui/components/ConfirmDialog/useConfirmDialog';
import DropdownMenu from '@/app/_ui/components/DropdownMenu/DropdownMenu';
import DropdownMenuContent from '@/app/_ui/components/DropdownMenu/DropdownMenuContent';
import DropdownMenuItem from '@/app/_ui/components/DropdownMenu/DropdownMenuItem';
import DropdownMenuTrigger from '@/app/_ui/components/DropdownMenu/DropdownMenuTrigger';
import Icon from '@/app/_ui/components/Icon/Icon';
import Typography from '@/app/_ui/components/Typography/Typography';
import ClientMark from '@/app/_wms/components/ClientMark';
import LocationBadge from '@/app/_wms/components/LocationBadge';
import RelabelRemainderPrompt from '@/app/_wms/components/RelabelRemainderPrompt';
import type { RemainderToRelabel } from '@/app/_wms/components/RelabelRemainderPrompt';
import ScanInput from '@/app/_wms/components/ScanInput';
import type { ScanInputHandle } from '@/app/_wms/components/ScanInput';
import usePrintPcoLabels, { pcoLabelsPrinted } from '@/app/_wms/hooks/usePrintPcoLabels';
import useWmsApi from '@/app/_wms/hooks/useWmsApi';
import caseScanMatchesLwin from '@/app/_wms/utils/caseScanMatchesLwin';
import lwinPackAgnosticPattern from '@/app/_wms/utils/lwinPackAgnosticPattern';
import normalizeLwin18 from '@/app/_wms/utils/normalizeLwin18';
import pakKeyOf from '@/app/_wms/utils/pakKeyOf';
import useTRPC from '@/lib/trpc/browser';

/**
 * WMS Pick List Detail / Mobile Picking Workflow
 */
const WMSPickListDetailPage = () => {
  const params = useParams();
  const router = useRouter();
  const api = useTRPC();
  const wmsApi = useWmsApi();
  const queryClient = useQueryClient();
  const pickListId = params.pickListId as string;

  const [currentItemIndex, setCurrentItemIndex] = useState(0);
  const [pickingItem, setPickingItem] = useState<{
    itemId: string;
    productName: string;
    lwin18: string;
    quantityNeeded: number;
    suggestedLocationId: string | null;
    isBottlePick: boolean;
  } | null>(null);
  const [pickedLocationId, setPickedLocationId] = useState<string | null>(null);
  const [pickedLocationCode, setPickedLocationCode] = useState('');
  /*
    The stock codes held in the scanned bay. A case whose label matches one of
    them is labelled correctly, whatever pack the line was written against: the
    opened Soutard-Cadet at C-03-00 wore its new single-bottle label, and the
    line still named the sealed 12-pack, so every scan said "relabel it".
  */
  const [bayStockCodes, setBayStockCodes] = useState<string[]>([]);
  const [pickedQuantity, setPickedQuantity] = useState(0);
  const [caseVerified, setCaseVerified] = useState(false);
  const [scanStep, setScanStep] = useState<'location' | 'case'>('location');
  const [scannedBarcodes, setScannedBarcodes] = useState<Set<string>>(new Set());
  const [duplicateScanError, setDuplicateScanError] = useState<string | null>(null);
  const { confirm, confirmDialog } = useConfirmDialog();
  const [locationError, setLocationError] = useState<string | null>(null);
  const [isLookingUpLocation, setIsLookingUpLocation] = useState(false);

  const scanInputRef = useRef<ScanInputHandle>(null);

  // Fetch pick list from cloud tRPC (not the NUC mirror): the local server's
  // response doesn't include quantity_bottles, which the split-case UI needs.
  // This is a page-load read, not a per-scan action, so latency is fine; scan
  // and pick actions still route through the NUC.
  const { data, isLoading } = useQuery({
    ...api.wms.admin.picking.getOne.queryOptions({ pickListId }),
  });

  // Lookalike wines in stock — warn the picker when the current wine has a
  // confusingly-similar twin (the Talenti vs Talenti Piero trap).
  const { data: lookalikeData } = useQuery({
    ...api.wms.admin.stock.lookalikes.queryOptions(),
    staleTime: 5 * 60 * 1000,
  });

  // Resolve the private-client order (PCO) behind this pick, if any, so the
  // operator can print client labels without leaving the pick flow. Returns
  // null for non-PCO picks (distributor/consignment orders), which hides the
  // label action entirely.
  const { data: pcoRef } = useQuery({
    ...api.wms.admin.picking.resolvePcoOrder.queryOptions({ pickListId }),
  });
  const { data: pcoOrder } = useQuery({
    ...api.privateClientOrders.adminGetOne.queryOptions({
      id: pcoRef?.orderId ?? '',
    }),
    enabled: !!pcoRef?.orderId,
  });
  const {
    printLabels,
    buildLabels,
    isPrinting: isPrintingLabels,
  } = usePrintPcoLabels();
  /** The per-case list, opened to reprint a single missed label */
  const [showCaseLabels, setShowCaseLabels] = useState(false);
  /*
    Every PCO pick needs its client labels, and the button at the top was easy
    to miss. So they print on their own when the last line is picked (below),
    and Complete prints them first if that did not happen. If the printer can't
    be reached the pick is not completed; the picker retries or completes
    without labels.
  */
  const [labelsPrinted, setLabelsPrinted] = useState(false);
  const [labelPrintFailed, setLabelPrintFailed] = useState(false);
  useEffect(() => {
    setLabelsPrinted(pcoLabelsPrinted(pcoOrder?.orderNumber));
  }, [pcoOrder?.orderNumber]);
  const printAllLabels = useCallback(async () => {
    if (!pcoOrder) return false;
    const ok = await printLabels(pcoOrder);
    if (ok) {
      setLabelsPrinted(true);
      setLabelPrintFailed(false);
    }
    return ok;
  }, [pcoOrder, printLabels]);
  /*
    Set when a pick cracked a case. The bottles left over are physically still
    in the box they came out of, wearing its label, so the picker is asked to
    print the new one before that box goes back on the shelf.
  */
  const [remainderToRelabel, setRemainderToRelabel] =
    useState<RemainderToRelabel | null>(null);

  // Invalidate both cloud tRPC and local NUC pick queries
  const invalidatePickQueries = () => {
    void queryClient.invalidateQueries({ queryKey: [['wms', 'admin', 'picking']] });
    void queryClient.invalidateQueries({ queryKey: ['wms', 'pickList'] });
    void queryClient.invalidateQueries({ queryKey: ['wms', 'pickLists'] });
  };

  // Shared reset after any successful pick
  const resetAfterPick = () => {
    invalidatePickQueries();
    setPickingItem(null);
    setPickedLocationId(null);
    setPickedLocationCode('');
    setPickedQuantity(0);
    setCaseVerified(false);
    setScanStep('location');
    setScannedBarcodes(new Set());
    setDuplicateScanError(null);
    setLocationError(null);
    // Reset to first unpicked item (list re-sorts after invalidation)
    setCurrentItemIndex(0);
  };

  /*
    Say that the pick landed.

    Neither pick mutation confirmed anything: the screen simply blanked and
    re-sorted to the next unpicked line. After a re-sync splits an order line,
    that next line is the SAME wine at the SAME bay, so a pick that had already
    committed looked to the operator like one that had failed — and the retry
    lands on the remainder line, which is a different row and does commit. The
    guard above only refuses the same line twice; it cannot see this. A
    shortage is all that stopped a double-pick shipping.
  */
  // Whole-case pick — routes through local NUC when available
  const pickItemMutation = useMutation({
    ...wmsApi.pickItemMutationOptions(),
    onSuccess: (result) => {
      // Built before the reset clears it. The local NUC returns a thinner
      // shape than the cloud, so this says it from what the screen knows.
      const where = pickedLocationCode || pickedLocationId ? ` from ${pickedLocationCode}` : '';
      const qty = pickedQuantity;

      resetAfterPick();
      // A short pick leaves the rest as the next line, which has to be said or
      // it reads as the same pick asked for twice
      const message = (result as { message?: string } | undefined)?.message;
      toast.success(message?.includes('still to pick') ? message : `Picked ${qty} case(s)${where}`);
    },
    // Re-read the list so the bay shown is one that can still cover the pick.
    onError: () => invalidatePickQueries(),
  });

  // Bottle (split-case) pick — always cloud tRPC; the local NUC server has no
  // bottle/auto-split logic.
  const pickBottlesMutation = useMutation({
    ...api.wms.admin.picking.pickItem.mutationOptions(),
    onSuccess: (result) => {
      resetAfterPick();
      toast.success(result?.message ?? 'Picked');

      // Only a cracked case leaves one; a clean pick returns null.
      if (result?.remainder) setRemainderToRelabel(result.remainder);
    },
    onError: () => invalidatePickQueries(),
  });

  // The rest of a short pick is not in the building: let the order go short
  const [confirmShortId, setConfirmShortId] = useState<string | null>(null);
  const shipShortMutation = useMutation({
    ...api.wms.admin.picking.shipShortRemainder.mutationOptions(),
    onSuccess: (result) => {
      setConfirmShortId(null);
      invalidatePickQueries();
      toast.success(result.message);
    },
    onError: (error) => toast.error(error.message),
  });

  // Complete pick list mutation — routes through local NUC when available
  const completeMutation = useMutation({
    ...wmsApi.pickCompleteMutationOptions(),
    onSuccess: () => {
      invalidatePickQueries();
      router.push('/platform/admin/wms/pick');
    },
    // A refused completion used to just stop spinning: say why
    onError: (error) => toast.error(error.message),
  });

  // Delete pick list mutation
  const deleteMutation = useMutation({
    ...api.wms.admin.picking.delete.mutationOptions(),
    onSuccess: (result) => {
      toast.success(result.message);
      router.push('/platform/admin/wms/pick');
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to delete pick list');
    },
  });

  // Re-sync this pick to the current Zoho order (order edited after release).
  // Rebuilds unpicked lines, preserves already-picked ones, clears the flag.
  const resyncMutation = useMutation({
    ...api.wms.admin.picking.resync.mutationOptions(),
    onSuccess: (result) => {
      invalidatePickQueries();
      toast.success(result.message);
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to re-sync pick list');
    },
  });

  // Forced pull of THIS order from Zoho, run before the re-sync below.
  const syncOrderMutation = useMutation({
    ...api.zohoSalesOrders.refreshOrders.mutationOptions(),
  });

  /**
   * Refresh from Zoho, then rebuild the unpicked lines.
   *
   * The forced pull matters: correcting a SKU on the Zoho item master does not
   * bump the sales order's last-modified time, so the routine poll skips it and
   * a re-sync alone would rebuild from the same stale SKU. Only this order is
   * fetched (onlyTheseOrders): the full sync ran past the request timeout and
   * the warning below then appeared even though Zoho was fine. If the refresh
   * genuinely fails we still re-sync from stored lines rather than block the pick.
   */
  const handleResync = async () => {
    if (data?.orderNumber) {
      const refreshFailed = await syncOrderMutation
        .mutateAsync({ orderNumbers: [data.orderNumber] })
        .then((result) => result.errors > 0)
        .catch(() => true);
      if (refreshFailed) {
        toast.error('Zoho refresh failed. Re-syncing from the lines already stored.');
      }
    }
    resyncMutation.mutate({ pickListId });
  };

  const isResyncing = syncOrderMutation.isPending || resyncMutation.isPending;

  // Location lookup mutation — routes through local NUC when available
  const { mutateAsync: lookupLocation } = useMutation({
    ...wmsApi.scanLocationMutationOptions(),
  });

  const handleDelete = async () => {
    const ok = await confirm({
      title: 'Delete pick list?',
      description: 'The order will be reset so you can release it again.',
      confirmLabel: 'Delete',
      tone: 'danger',
      size: 'scanner',
    });
    if (ok) deleteMutation.mutate({ pickListId });
  };

  // Auto-focus scan input
  useEffect(() => {
    if (scanInputRef.current && !pickingItem) {
      const timer = setTimeout(() => {
        scanInputRef.current?.focus();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [pickingItem, data]);

  // Handle location barcode scan
  const handleLocationScan = useCallback(async (barcode: string) => {
    setDuplicateScanError(null);

    // Check for duplicate scan
    if (scannedBarcodes.has(barcode.toUpperCase())) {
      setDuplicateScanError(`Barcode already scanned: ${barcode}`);
      return;
    }

    /*
      A case label scanned at the bay step: it is the wine's code, not a bay,
      and "Location not found: 1848333-2020-01-00750" left the picker unsure
      what went wrong. Say what to scan instead.
    */
    if (/^\d{7}-?\d{4}-?\d{2}-?\d{5}$/.test(barcode.trim())) {
      setLocationError('That is a case label. Scan the bay label on the shelf, or tap Skip Scan.');
      return;
    }

    setIsLookingUpLocation(true);
    setLocationError(null);
    try {
      const result = await lookupLocation({ barcode });

      /*
        Any bay holding this wine is accepted, not only the suggested one. The
        suggestion is a best guess; the picker can see a shelf holding the same
        wine, and blocking them sent people up to a pallet for a case within
        reach. A bay that does not hold the wine at all is still refused here,
        at the scan — accepting it let any barcode through until Confirm.

        Matched pack-agnostically, like the pick itself. A line whose code
        cannot be split (released before it had a usable LWIN) is left to the
        pick, which falls back to the product name at the bay.
      */
      if (pickingItem && lwinPackAgnosticPattern(pickingItem.lwin18)) {
        const wanted = pakKeyOf(normalizeLwin18(pickingItem.lwin18));
        const holdsWine = result.stock.some(
          (row) => pakKeyOf(normalizeLwin18(row.lwin18)) === wanted,
        );

        if (!holdsWine) {
          const suggestedCode = data?.items.find((i) => i.id === pickingItem.itemId)?.suggestedLocationCode;
          setLocationError(
            `${pickingItem.productName} is not in ${result.location.locationCode}${suggestedCode ? ` — try ${suggestedCode}` : ''}`,
          );
          return;
        }
      }

      setPickedLocationId(result.location.id);
      setPickedLocationCode(result.location.locationCode);
      setBayStockCodes(
        result.stock.map((row) => row.lwin18.replace(/-/g, '').toLowerCase()),
      );
      setScanStep('case');
      setScannedBarcodes((prev) => new Set(prev).add(barcode.toUpperCase()));
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Location not found';
      setLocationError(errorMsg);
    } finally {
      setIsLookingUpLocation(false);
    }
  }, [scannedBarcodes, lookupLocation, pickingItem, data]);

  // Handle case barcode scan
  const handleCaseScan = useCallback((barcode: string) => {
    setDuplicateScanError(null);

    // Check for duplicate scan
    if (scannedBarcodes.has(barcode.toUpperCase())) {
      setDuplicateScanError(`Barcode already scanned: ${barcode}`);
      return;
    }

    if (!pickingItem) return;

    /*
      Matched on wine, vintage and bottle size — not on the pack.

      A cracked case keeps the label it was printed with: two bottles off a
      3-pack leaves a `…-01-…` stock row inside a box still marked `…-03-…`.
      Comparing the whole code could never match that box, and the only way
      past it was "Skip Scan — Confirm Manually", which verifies nothing. The
      pack digit is the one part of that label already known to be stale.
    */
    const normalizedScan = barcode.replace(/-/g, '').toLowerCase();
    const normalizedLwin = pickingItem.lwin18.replace(/-/g, '').toLowerCase();
    // One way only: the scan may carry the code (`CASE-{lwin18}-001`), but a
    // scan that is merely part of the code — `2015`, `750`, a bare wine ID —
    // says nothing about which case this is.
    const exactMatch =
      normalizedScan.includes(normalizedLwin) ||
      // A label for stock actually in this bay is a correct label
      (caseScanMatchesLwin(barcode, pickingItem.lwin18) &&
        bayStockCodes.some((code) => normalizedScan.includes(code)));

    if (exactMatch || caseScanMatchesLwin(barcode, pickingItem.lwin18)) {
      setCaseVerified(true);
      setScannedBarcodes((prev) => new Set(prev).add(barcode.toUpperCase()));

      /*
        No "relabel it" note here. A verified scan that also raised a doubt
        left pickers unsure the right case was in their hands (Kevin, 19 Dec).
        A box that really needs a new label is handled by the relabel prompt
        after Confirm Pick, when a case is actually broken.
      */
    } else {
      toast.error('Wrong case — barcode does not match this product');
    }
  }, [scannedBarcodes, pickingItem, bayStockCodes]);

  // Get current unpicked item - sorted by location for optimal pick path
  const unpickedItems = useMemo(
    () =>
      (data?.items.filter((i) => !i.isPicked) ?? []).sort((a, b) => {
        const locA = a.suggestedLocationCode ?? 'ZZZ';
        const locB = b.suggestedLocationCode ?? 'ZZZ';
        return locA.localeCompare(locB);
      }),
    [data?.items],
  );
  const currentItem = unpickedItems[currentItemIndex];

  // A tapped line in All Items becomes the current item, scrolled into view
  const currentCardRef = useRef<HTMLDivElement>(null);
  const jumpToItem = (itemId: string) => {
    const index = unpickedItems.findIndex((item) => item.id === itemId);
    if (index < 0) return;
    setCurrentItemIndex(index);
    requestAnimationFrame(() => currentCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const currentLookalikes = currentItem
    ? lookalikeData?.byLwin18[currentItem.lwin18] ?? []
    : [];

  // Get next location hint for picker
  const nextItem = unpickedItems[currentItemIndex + 1];
  const nextLocationHint = nextItem?.suggestedLocationCode;

  /*
    The line being picked, by id rather than by position.

    The list is sorted by bay, and the bay is now worked out from live stock on
    every read. A refresh mid-pick that moves this line to another bay also
    moves it in the sort, and reading by index would then show the picker a
    different wine's bay while they hold this one.
  */
  const pickingLine =
    (pickingItem && data?.items.find((item) => item.id === pickingItem.itemId)) ||
    currentItem;

  // Start picking current item
  const startPicking = () => {
    if (!currentItem) return;
    /*
      A new line starts clean. A refusal on an earlier line stayed on screen:
      picking Charles Lachaux at B-04-01 showed "The Philipponnat ... belongs
      to Ihab Toma" from the line before it (Kevin, 19 Dec 2026).
    */
    pickItemMutation.reset();
    pickBottlesMutation.reset();
    const isBottle = currentItem.quantityBottles != null;
    const needed = currentItem.quantityBottles ?? currentItem.quantityCases;
    setPickingItem({
      itemId: currentItem.id,
      productName: currentItem.productName,
      lwin18: currentItem.lwin18,
      quantityNeeded: needed,
      suggestedLocationId: currentItem.suggestedLocationId,
      isBottlePick: isBottle,
    });
    setPickedQuantity(needed);
    setPickedLocationId(null);
    setPickedLocationCode('');
    setBayStockCodes([]);
    setCaseVerified(false);
    setScanStep('location');
    setLocationError(null);
    setDuplicateScanError(null);
    // Note: Don't reset scannedBarcodes here - we want to prevent re-scanning across items
  };

  // Confirm pick
  const confirmPick = () => {
    if (!pickingItem) {
      return;
    }

    // Use scanned location or fall back to suggested
    const locationId = pickedLocationId ?? pickingItem.suggestedLocationId;

    if (!locationId) {
      return;
    }

    if (pickingItem.isBottlePick) {
      // Split-case pick: send the bottle count; the engine auto-splits the case.
      pickBottlesMutation.mutate({
        pickListItemId: pickingItem.itemId,
        pickedFromLocationId: locationId,
        pickedQuantity: 1,
        pickedBottles: pickedQuantity,
      });
    } else {
      pickItemMutation.mutate({
        pickListItemId: pickingItem.itemId,
        pickedFromLocationId: locationId,
        pickedQuantity: pickedQuantity,
      });
    }
  };

  // Handle complete
  const handleComplete = async ({ skipLabels = false } = {}) => {
    if (!data) return;
    if (pcoRef?.orderId && !labelsPrinted && !skipLabels) {
      const ok = await printAllLabels();
      if (!ok) {
        setLabelPrintFailed(true);
        return;
      }
    }
    completeMutation.mutate({ pickListId: data.id });
  };
  /** A PCO pick still waiting on its labels */
  const labelsDue = !!pcoRef?.orderId && !labelsPrinted;
  /*
    Automatic: the moment the last line is picked the cases are in hand, so the
    labels print without a press. Once per order on this device; if the printer
    can't be reached, Complete offers the print again.
  */
  const autoPrintTried = useRef(false);
  const lastLinePicked =
    !!data && data.status !== 'completed' && data.items.length > 0 && unpickedItems.length === 0;
  useEffect(() => {
    if (!lastLinePicked || !labelsDue || !pcoOrder || autoPrintTried.current) return;
    autoPrintTried.current = true;
    void printAllLabels().then((ok) => {
      if (!ok) setLabelPrintFailed(true);
    });
  }, [lastLinePicked, labelsDue, pcoOrder, printAllLabels]);

  if (isLoading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Icon icon={IconLoader2} className="animate-spin" size="lg" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="px-4 py-6">
        <Typography variant="headingMd">Pick list not found</Typography>
      </div>
    );
  }

  const isComplete = data.status === 'completed';
  const allPicked = unpickedItems.length === 0;

  // Format case config badge text
  const formatCaseConfig = (item: { caseConfig: number | null; bottleSize: string | null }) => {
    if (!item.caseConfig) return null;
    return `${item.caseConfig}x${item.bottleSize ?? '75cl'}`;
  };

  // A "crack" pick = pulling loose bottles out of a sealed multi-pack, and it
  // is only a crack when the bottles wanted do not come out as whole cases.
  //
  // This used to fire whenever a line was expressed in bottles at all, so a
  // pick of three bottles from a three-pack read "Break open a 3x75cl case —
  // take 3 bottles, return 0 to the shelf". That is one sealed case and no
  // break, and telling someone to open it and hand-count is exactly how three
  // bottles leave as one. PL-2026-0048 went out that way.
  const looseBottles = (item: {
    quantityBottles?: number | null;
    caseConfig: number | null;
  }) => {
    const pack = item.caseConfig ?? 1;

    if (item.quantityBottles == null || pack <= 1) return 0;

    return item.quantityBottles % pack;
  };

  /** Whole sealed cases this line is made of, before any remainder */
  const wholeCases = (item: {
    quantityBottles?: number | null;
    caseConfig: number | null;
  }) => {
    const pack = item.caseConfig ?? 1;

    if (item.quantityBottles == null || pack <= 1) return 0;

    return Math.floor(item.quantityBottles / pack);
  };

  /**
   * Loose bottles this line can take from a case already opened in the bay,
   * instead of breaking a new one. All or nothing: a part-cover still needs a
   * break, and the pick itself takes the loose bottles first either way.
   */
  const fromOpened = (item: {
    quantityBottles?: number | null;
    caseConfig: number | null;
    looseOnHand?: number;
  }) => {
    const need = looseBottles(item);
    return need > 0 && (item.looseOnHand ?? 0) >= need ? need : 0;
  };

  const isCrackPick = (item: {
    quantityBottles?: number | null;
    caseConfig: number | null;
    looseOnHand?: number;
  }) => looseBottles(item) > 0 && fromOpened(item) === 0;

  /** Said instead of "Break open a case" when an opened one is on the shelf */
  const openedCaseNote = (item: {
    quantityBottles?: number | null;
    caseConfig: number | null;
    bottleSize: string | null;
    looseOnHand?: number;
  }) => {
    const n = fromOpened(item);
    const whole = wholeCases(item);
    return `${
      whole > 0
        ? `Take ${whole} sealed ${formatCaseConfig(item)} case${whole === 1 ? '' : 's'}, plus `
        : 'Take '
    }${n} loose bottle${n === 1 ? '' : 's'} from the case already opened on the shelf. Do not break a new case.`;
  };

  return (
    <div className="mx-auto max-w-lg px-3 py-4 sm:px-4 md:max-w-2xl">
      {/* Compact Header */}
      <div className="mb-3 flex items-center gap-3">
        <Button variant="ghost" className="h-10 w-10" asChild>
          <Link href="/platform/admin/wms/pick" aria-label="Back to pick lists">
            <Icon icon={IconArrowLeft} size="sm" />
          </Link>
        </Button>
        {data.customerName ? (
          <ClientMark logoUrl={data.customerLogoUrl} name={data.customerName} size="lg" />
        ) : null}
        <div className="min-w-0 flex-1">
          {data.customerName ? (
            <div className="truncate text-sm font-semibold text-text-primary">
              {data.customerName}
            </div>
          ) : null}
          <div className="flex items-center gap-2">
            <Typography variant="headingSm" className="truncate">
              {data.pickListNumber}
            </Typography>
            <span className="shrink-0 rounded bg-fill-secondary px-1.5 py-0.5 text-xs font-medium text-text-muted">
              {data.invoiceNumber ?? data.orderNumber}
            </span>
            {/* Both references, not one or the other: the office quotes the
                invoice, the warehouse paperwork quotes the SO. */}
            {data.invoiceNumber && data.orderNumber && (
              <span className="shrink-0 text-xs font-medium text-text-muted/70">
                {data.orderNumber}
              </span>
            )}
          </div>
          {/* Progress bar inline */}
          <div className="mt-1.5 flex items-center gap-2">
            <div className="h-1.5 flex-1 rounded-full bg-fill-secondary">
              <div
                className="h-1.5 rounded-full bg-text-primary transition-all"
                style={{ width: `${data.progress.percent}%` }}
              />
            </div>
            <span className="shrink-0 text-xs font-medium text-text-muted">
              {data.progress.pickedCases}/{data.progress.totalCases}
            </span>
          </div>
        </div>
        <a
          href={`/api/admin/wms/picking-list/${pickListId}`}
          target="_blank"
          rel="noopener noreferrer"
          title="Print picking list"
          aria-label="Print picking list"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-text-muted hover:bg-fill-secondary"
        >
          <Icon icon={IconPrinter} size="sm" />
        </a>
        {/* Destructive actions live behind the overflow menu, away from Print */}
        {!isComplete && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                className="h-10 w-10 shrink-0 text-text-muted"
                disabled={deleteMutation.isPending}
                aria-label="More actions"
              >
                <Icon
                  icon={deleteMutation.isPending ? IconLoader2 : IconDots}
                  size="sm"
                />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                colorRole="danger"
                size="lg"
                className="min-h-12"
                onSelect={() => void handleDelete()}
              >
                <Icon icon={IconTrash} size="sm" />
                Delete pick list
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Print the full picking list — prominent, primary call to action */}
      {!pickingItem && (
        <a
          href={`/api/admin/wms/picking-list/${pickListId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-3 flex w-full items-center gap-3 rounded-xl border-2 border-text-primary bg-surface-secondary px-4 py-3 transition-colors hover:bg-surface-secondary active:scale-[0.99] dark:border-text-primary dark:bg-surface-secondary"
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-surface-secondary0 text-white">
            <Icon icon={IconPrinter} size="md" />
          </span>
          <span className="min-w-0 flex-1">
            <Typography
              variant="bodyMd"
              className="font-bold text-text-primary dark:text-text-primary"
            >
              Print Pick List
            </Typography>
            <Typography variant="bodyXs" colorRole="muted">
              Route-ordered walk sheet — bays, quantities &amp; repacks
            </Typography>
          </span>
          <Icon
            icon={IconChevronRight}
            size="sm"
            className="shrink-0 text-text-primary"
          />
        </a>
      )}

      {/* Re-sync to the current Zoho order. Shown on any unfinished pick, not
          just flagged ones: a SKU corrected on the Zoho item master never
          raises the flag, because that edit doesn't bump the order's
          last-modified time. Amber when Zoho reported a real change. */}
      {!isComplete && (
        <div
          className={
            data.soModifiedAfterRelease
              ? 'mb-3 flex items-start gap-3 rounded-lg border-2 border-amber-400 bg-amber-50 px-4 py-3 dark:bg-amber-900/20'
              : 'mb-3 flex items-start gap-3 rounded-lg border border-border-primary bg-surface-muted px-4 py-3'
          }
        >
          {data.soModifiedAfterRelease && (
            <Icon
              icon={IconAlertTriangle}
              size="sm"
              className="mt-0.5 shrink-0 text-amber-600"
            />
          )}
          <div className="min-w-0 flex-1">
            <Typography
              variant="bodySm"
              className={
                data.soModifiedAfterRelease
                  ? 'font-semibold text-amber-800 dark:text-amber-300'
                  : 'font-semibold'
              }
            >
              {data.soModifiedAfterRelease
                ? 'Order changed in Zoho after release'
                : 'Lines not matching stock?'}
            </Typography>
            <Typography variant="bodyXs" colorRole="muted" className="mt-0.5">
              {data.soModifiedAfterRelease
                ? 'This pick may be out of date. Re-sync to match the current order — already-picked lines are kept.'
                : 'Pull the latest from Zoho and rebuild the unpicked lines. Use this after correcting a SKU. Already-picked lines are kept.'}
            </Typography>
          </div>
          <Button
            variant="outline"
            size="sm"
            className={
              data.soModifiedAfterRelease
                ? 'h-9 shrink-0 border-amber-400 text-amber-700'
                : 'h-9 shrink-0'
            }
            onClick={() => void handleResync()}
            disabled={isResyncing}
          >
            <ButtonContent iconLeft={isResyncing ? IconLoader2 : IconRefresh}>
              {isResyncing ? 'Syncing…' : 'Re-sync'}
            </ButtonContent>
          </Button>
        </div>
      )}

      {/* PCO client labels — secondary action; only shown for picks that
          resolve to a private-client order */}
      {pcoRef?.orderId && (
        <div className="mb-3">
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              onClick={() => void printAllLabels()}
              disabled={!pcoOrder || isPrintingLabels}
              title="Print every case label for this order"
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg border border-border-primary bg-fill-secondary px-4 py-2.5 text-left transition-colors hover:bg-fill-muted disabled:opacity-60"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-surface-brand text-text-primary">
                <Icon
                  icon={isPrintingLabels ? IconLoader2 : IconTag}
                  size="sm"
                  className={isPrintingLabels ? 'animate-spin' : ''}
                />
              </span>
              <span className="min-w-0 flex-1">
                <Typography variant="bodySm" className="font-semibold text-text-primary">
                  {isPrintingLabels
                    ? 'Printing…'
                    : labelsPrinted
                      ? 'PCO Labels printed · reprint'
                      : 'Print PCO Labels'}
                </Typography>
                <Typography variant="bodyXs" colorRole="muted" className="truncate">
                  {pcoRef.orderNumber}
                  {labelsPrinted ? '' : ' · prints when the last line is picked'}
                </Typography>
              </span>
              {pcoRef.labelCount ? (
                <span className="shrink-0 rounded-full bg-surface-brand px-2.5 py-1 text-xs font-semibold text-text-primary">
                  {pcoRef.labelCount} label{pcoRef.labelCount === 1 ? '' : 's'}
                </span>
              ) : null}
            </button>
            {/* One label at a time, for the case that came out bare */}
            <button
              type="button"
              onClick={() => setShowCaseLabels((open) => !open)}
              disabled={!pcoOrder}
              className="shrink-0 rounded-lg border border-border-primary bg-fill-secondary px-3 text-xs font-semibold text-text-primary hover:bg-fill-muted disabled:opacity-60"
            >
              {showCaseLabels ? 'Close' : 'Choose'}
            </button>
          </div>

          {showCaseLabels && pcoOrder && (
            <ul className="mt-2 divide-y divide-border-muted rounded-lg border border-border-primary">
              {buildLabels(pcoOrder).map((label) => (
                <li key={label.key} className="flex items-center gap-3 px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <Typography variant="bodySm" className="truncate font-medium text-text-primary">
                      {label.data.productName}
                      {label.data.vintage ? ` ${label.data.vintage}` : ''}
                    </Typography>
                    <Typography variant="bodyXs" colorRole="muted">
                      {label.casesOnLine === 1
                        ? 'single case'
                        : `case ${label.caseNumber} of ${label.casesOnLine}`}
                    </Typography>
                  </span>
                  <button
                    type="button"
                    onClick={() => void printLabels(pcoOrder, [label.key])}
                    disabled={isPrintingLabels}
                    className="flex h-10 shrink-0 items-center gap-1.5 rounded-md border border-border-primary px-3 text-xs font-semibold text-text-primary hover:bg-fill-muted disabled:opacity-60"
                  >
                    <Icon icon={IconTag} size="sm" />
                    Print
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/*
        Stands between the pick and the next one, because the only moment this
        is easy is while the box is still in someone's hands.
      */}
      {remainderToRelabel && (
        <RelabelRemainderPrompt
          remainder={remainderToRelabel}
          onDone={() => setRemainderToRelabel(null)}
        />
      )}

      {/* Completed State */}
      {isComplete && (
        <Card>
          <CardContent className="p-6 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/30">
              <Icon icon={IconCheck} size="lg" className="text-emerald-600" />
            </div>
            <Typography variant="headingSm" className="mb-1">
              Pick List Complete
            </Typography>
            <Typography variant="bodyXs" colorRole="muted">
              All items have been picked.
            </Typography>
          </CardContent>
        </Card>
      )}

      {/* All Picked - Ready to Complete */}
      {allPicked && !isComplete && (
        <Card>
          <CardContent className="p-5 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900/30">
              <Icon icon={IconCheck} size="lg" className="text-emerald-600" />
            </div>
            <Typography variant="headingSm" className="mb-1">
              All Items Picked
            </Typography>
            <Typography variant="bodyXs" colorRole="muted" className="mb-4">
              {labelsDue
                ? 'Client labels print first, then the pick list completes'
                : pcoRef?.orderId
                  ? 'PCO labels printed. Ready to complete the pick list'
                  : 'Ready to complete the pick list'}
            </Typography>
            {labelPrintFailed && labelsDue && (
              <div className="mb-3 flex items-start gap-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2 text-left dark:bg-amber-900/20">
                <Icon icon={IconAlertTriangle} size="sm" className="mt-0.5 shrink-0 text-amber-600" />
                <Typography variant="bodySm" className="font-semibold text-amber-800 dark:text-amber-300">
                  Labels did not print. Check the printer and try again.
                </Typography>
              </div>
            )}
            <Button
              variant="default"
              className="h-14 w-full text-base font-semibold shadow-sm"
              onClick={() => void handleComplete()}
              disabled={
                completeMutation.isPending ||
                isPrintingLabels ||
                // Wait for the order so the labels can actually be built
                (labelsDue && !pcoOrder)
              }
            >
              <ButtonContent
                iconLeft={
                  completeMutation.isPending || isPrintingLabels
                    ? IconLoader2
                    : labelsDue
                      ? IconTag
                      : IconCheck
                }
              >
                {isPrintingLabels
                  ? 'Printing labels…'
                  : completeMutation.isPending
                    ? 'Completing...'
                    : labelsDue
                      ? 'Print Labels & Complete'
                      : 'Complete Pick List'}
              </ButtonContent>
            </Button>
            {labelPrintFailed && labelsDue && (
              <Button
                variant="outline"
                className="mt-2 h-12 w-full"
                onClick={() => void handleComplete({ skipLabels: true })}
                disabled={completeMutation.isPending || isPrintingLabels}
              >
                <ButtonContent iconLeft={IconCheck}>Complete without labels</ButtonContent>
              </Button>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Pre-Pick: Current Item Card ── */}
      {!isComplete && !allPicked && !pickingItem && currentItem && (
        <div ref={currentCardRef} className="scroll-mt-20 space-y-3">
          <Card className="border-2 border-text-primary">
            <CardContent className="p-0">
              {/* Item counter + location row */}
              <div className="flex items-center justify-between border-b border-border-primary px-4 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-text-primary">
                    {currentItemIndex + 1}/{unpickedItems.length}
                  </span>
                  {formatCaseConfig(currentItem) &&
                    (isCrackPick(currentItem) ? (
                      <span className="rounded bg-amber-500 px-1.5 py-0.5 text-xs font-bold uppercase tracking-wide text-white">
                        Break {formatCaseConfig(currentItem)}
                      </span>
                    ) : (
                      <span className="rounded bg-fill-secondary px-1.5 py-0.5 text-xs font-bold text-text-muted">
                        {formatCaseConfig(currentItem)}
                      </span>
                    ))}
                </div>
                {currentItem.suggestedLocationCode && (
                  <LocationBadge locationCode={currentItem.suggestedLocationCode} size="sm" />
                )}
              </div>

              {/* Product name */}
              <div className="px-4 pt-3 pb-2">
                <Typography variant="bodySm" className="font-semibold leading-tight">
                  {currentItem.productName}
                </Typography>
                <Typography variant="bodyXs" colorRole="muted" className="mt-0.5 font-mono text-xs">
                  {currentItem.lwin18}
                </Typography>
              </div>

              {/* Lookalike alert — a confusingly-similar wine is also in stock */}
              {currentLookalikes.length > 0 && (
                <div className="mx-4 mb-2 rounded-lg border border-red-300 bg-red-50 px-3 py-2 dark:border-red-800 dark:bg-red-900/20">
                  <p className="flex items-center gap-1.5 text-[12px] font-bold text-red-700 dark:text-red-300">
                    <IconAlertTriangle className="h-4 w-4 shrink-0" /> Lookalike in stock — check
                    the label!
                  </p>
                  <p className="mt-0.5 text-xs leading-snug text-red-600 dark:text-red-400">
                    Do not confuse with{' '}
                    {currentLookalikes.map((l, i) => (
                      <span key={l.lwin18}>
                        {i > 0 && ', '}
                        <b>{l.productName}</b>
                      </span>
                    ))}
                    . Confirm the LWIN on the case is{' '}
                    <span className="font-mono font-semibold">{currentItem.lwin18}</span>.
                  </p>
                </div>
              )}

              {fromOpened(currentItem) > 0 && (
                <div className="mx-4 mb-2 flex items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 dark:border-emerald-800 dark:bg-emerald-900/20">
                  <Icon icon={IconPackage} size="sm" className="shrink-0 text-emerald-600" />
                  <Typography variant="bodyXs" className="font-semibold text-emerald-800 dark:text-emerald-300">
                    {openedCaseNote(currentItem)}
                  </Typography>
                </div>
              )}

              {/* Crack-a-case alert — stock is a multi-pack, pick is loose bottles */}
              {isCrackPick(currentItem) && (
                <div className="mx-4 mb-2 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 dark:border-amber-800 dark:bg-amber-900/20">
                  <Icon icon={IconPackage} size="sm" className="shrink-0 text-amber-600" />
                  <Typography variant="bodyXs" className="font-semibold text-amber-800 dark:text-amber-300">
                    {wholeCases(currentItem) > 0
                      ? `Take ${wholeCases(currentItem)} sealed ${formatCaseConfig(currentItem)} case${wholeCases(currentItem) === 1 ? '' : 's'}, then break one more — `
                      : `Break open a ${formatCaseConfig(currentItem)} case — `}
                    take {looseBottles(currentItem)} loose bottle
                    {looseBottles(currentItem) === 1 ? '' : 's'}, return{' '}
                    {(currentItem.caseConfig ?? 0) - looseBottles(currentItem)} to
                    the shelf. {currentItem.quantityBottles} bottles in total.
                  </Typography>
                </div>
              )}

              {/* Quantity + Location — side by side */}
              <div className="grid grid-cols-2 gap-px bg-border-primary">
                <div className="bg-fill-secondary px-4 py-3 text-center">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Pick Qty
                  </span>
                  <div className="text-3xl font-bold text-text-primary">
                    {currentItem.quantityBottles ?? currentItem.quantityCases}
                  </div>
                  <span className="text-xs text-text-muted">
                    {currentItem.quantityBottles != null
                      ? isCrackPick(currentItem)
                        ? `loose bottle${currentItem.quantityBottles === 1 ? '' : 's'} — not a case`
                        : // Expressed in bottles but they come out as whole
                          // cases. Saying so stops a sealed case being opened
                          // and counted out by hand.
                          wholeCases(currentItem) > 0
                          ? `bottles — ${wholeCases(currentItem)} sealed case${wholeCases(currentItem) === 1 ? '' : 's'} of ${currentItem.caseConfig}, do not open`
                          : 'bottles'
                      : currentItem.caseConfig === 1
                        ? // A "case" of one is a bottle. Calling it a sealed
                          // case of 1 reads as a mistake on the scanner.
                          `single bottle${currentItem.quantityCases === 1 ? '' : 's'}`
                        : currentItem.caseConfig
                          ? `sealed case${currentItem.quantityCases === 1 ? '' : 's'} of ${currentItem.caseConfig}`
                          : 'cases'}
                  </span>
                </div>
                <div className="bg-fill-secondary px-4 py-3 text-center">
                  <span className="text-xs font-medium uppercase tracking-wider text-text-muted">
                    Bay
                  </span>
                  <div className="font-mono text-2xl font-bold text-text-primary">
                    {currentItem.suggestedLocationCode ?? '—'}
                  </div>
                  <span className="text-xs text-text-muted">
                    {currentItem.bayMovedFrom
                      ? `${currentItem.bayMovedFrom} is empty — stock moved here`
                      : 'go to location'}
                  </span>
                </div>
              </div>

              {/*
                The line's note, where the picker is looking. Held, unresolved,
                verify-the-wine and owner's-parcel notes were written to the
                line but never shown: the picker saw only Bay "—".
              */}
              {currentItem.notes && !currentItem.notes.startsWith('Split:') && (
                <div className="border-t border-border-muted bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
                  {currentItem.notes}
                </div>
              )}

              {/* Start picking — embedded in card */}
              <div className="p-3">
                <Button
                  variant="default"
                  className="h-14 w-full text-base font-semibold shadow-sm"
                  onClick={startPicking}
                >
                  <ButtonContent iconLeft={IconPackage}>Start Picking</ButtonContent>
                </Button>
              </div>
            </CardContent>
          </Card>

          {/* Prev / Skip navigation */}
          {unpickedItems.length > 1 && (
            <div className="flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                className="h-12"
                onClick={() => setCurrentItemIndex((prev) => prev - 1)}
                disabled={currentItemIndex === 0}
              >
                <Icon icon={IconChevronLeft} size="sm" />
                <span className="ml-1">Prev</span>
              </Button>
              <span className="text-xs text-text-muted">
                {currentItemIndex + 1} of {unpickedItems.length} remaining
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="h-12"
                onClick={() => setCurrentItemIndex((prev) => prev + 1)}
                disabled={currentItemIndex >= unpickedItems.length - 1}
              >
                <span className="mr-1">Skip</span>
                <Icon icon={IconChevronRight} size="sm" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* ── Active Picking Flow ── */}
      {pickingItem && (
        <div className="space-y-3">
          {/* Picking header bar — product + qty + location */}
          <div className="flex items-start gap-3 rounded-lg bg-surface-secondary p-3 dark:bg-surface-secondary">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-text-primary">Picking</span>
                {formatCaseConfig(pickingLine ?? { caseConfig: null, bottleSize: null }) && (
                  <span className="rounded bg-amber-100 px-1 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                    {formatCaseConfig(pickingLine ?? { caseConfig: null, bottleSize: null })}
                  </span>
                )}
              </div>
              <Typography variant="bodySm" className="mt-0.5 font-semibold leading-tight">
                {pickingItem.productName}
              </Typography>
            </div>
            <div className="shrink-0 text-right">
              <div className="text-2xl font-bold text-text-primary">{pickingItem.quantityNeeded}</div>
              <span className="text-xs text-text-muted">
                {pickingItem.isBottlePick ? 'bottles' : 'cases'}
              </span>
            </div>
          </div>

          {/*
            The break-a-case instruction again, for the whole scan.

            It used to show only on the line card, which is gone once Pick is
            tapped. A picker at the bay then saw "4 bottles" over a 6x75cl
            badge and nothing saying a case had to be opened, and the relabel
            prompt for the two left over only arrives after Confirm Pick.
          */}
          {pickingLine && fromOpened(pickingLine) > 0 && (
            <div className="flex items-center gap-2 rounded-lg border-2 border-emerald-400 bg-emerald-50 px-3 py-2 dark:border-emerald-800 dark:bg-emerald-900/20">
              <Icon icon={IconPackage} size="sm" className="shrink-0 text-emerald-600" />
              <Typography variant="bodySm" className="font-semibold text-emerald-800 dark:text-emerald-300">
                {openedCaseNote(pickingLine)}
              </Typography>
            </div>
          )}
          {pickingLine && isCrackPick(pickingLine) && (
            <div className="flex items-center gap-2 rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2 dark:border-amber-800 dark:bg-amber-900/20">
              <Icon icon={IconPackage} size="sm" className="shrink-0 text-amber-600" />
              <Typography variant="bodySm" className="font-semibold text-amber-800 dark:text-amber-300">
                {wholeCases(pickingLine) > 0
                  ? `Take ${wholeCases(pickingLine)} sealed ${formatCaseConfig(pickingLine)} case${wholeCases(pickingLine) === 1 ? '' : 's'}, then break one more — `
                  : `Break open a ${formatCaseConfig(pickingLine)} case — `}
                take {looseBottles(pickingLine)} loose bottle
                {looseBottles(pickingLine) === 1 ? '' : 's'}, return{' '}
                {(pickingLine.caseConfig ?? 0) - looseBottles(pickingLine)} to the
                shelf. You will be asked to relabel them after Confirm Pick.
              </Typography>
            </div>
          )}

          {/* GO TO LOCATION — prominent only during location step */}
          {pickingLine?.suggestedLocationCode && scanStep === 'location' && (
            <div className="rounded-lg border-2 border-amber-400 bg-amber-50 px-4 py-4 text-center dark:bg-amber-900/20">
              <span className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                Go to Bay
              </span>
              <div className="font-mono text-3xl font-bold text-amber-700 dark:text-amber-300">
                {pickingLine.suggestedLocationCode}
              </div>
              {pickingLine.bayMovedFrom && (
                <div className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                  {pickingLine.bayMovedFrom} is empty for this wine — use this bay instead
                </div>
              )}
            </div>
          )}

          {/* No suggested location warning */}
          {!pickingLine?.suggestedLocationCode && scanStep === 'location' && (
            <div className="rounded-lg border-2 border-red-400 bg-red-50 px-4 py-3 text-center dark:bg-red-900/20">
              <Typography variant="bodySm" className="font-semibold text-red-700 dark:text-red-300">
                No location found in system
              </Typography>
              <Typography variant="bodyXs" colorRole="muted" className="mt-0.5">
                Scan any bay where you find this product
              </Typography>
            </div>
          )}

          {/* Quantity adjuster */}
          <div className="flex items-center justify-between rounded-lg bg-fill-secondary px-4 py-2">
            <span className="text-xs font-medium text-text-muted">Qty</span>
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                className="h-10 w-10 text-lg"
                aria-label="One fewer"
                onClick={() => setPickedQuantity((prev) => Math.max(1, prev - 1))}
                disabled={pickedQuantity <= 1}
              >
                -
              </Button>
              <span className="w-10 text-center text-xl font-bold">{pickedQuantity}</span>
              <Button
                variant="outline"
                className="h-10 w-10 text-lg"
                aria-label="One more"
                // Capped at the line: the server refuses more than the line asks for
                onClick={() =>
                  setPickedQuantity((prev) =>
                    Math.min(pickingItem?.quantityNeeded ?? prev + 1, prev + 1),
                  )
                }
                disabled={pickedQuantity >= (pickingItem?.quantityNeeded ?? Infinity)}
              >
                +
              </Button>
            </div>
          </div>

          {/* Scan Steps — single card with two sections */}
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              {/* Step 1: Location */}
              <div className={`p-3 ${scanStep === 'location' ? 'bg-surface-secondary dark:bg-surface-secondary' : ''}`}>
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      pickedLocationCode
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                        : 'bg-surface-secondary text-text-primary dark:bg-surface-secondary dark:text-text-primary'
                    }`}>
                      {pickedLocationCode ? <Icon icon={IconCheck} size="sm" /> : '1'}
                    </span>
                    <span className="text-sm font-semibold">Scan Bay</span>
                  </div>
                  {pickedLocationCode && (
                    <span className="text-xs font-semibold text-emerald-600">{pickedLocationCode}</span>
                  )}
                </div>
                {scanStep === 'location' ? (
                  <div className="space-y-2">
                    <ScanInput
                      ref={scanInputRef}
                      onScan={handleLocationScan}
                      isLoading={isLookingUpLocation}
                      placeholder="Scan bay barcode..."
                      error={locationError ?? (duplicateScanError && scanStep === 'location' ? duplicateScanError : undefined)}
                      autoFocus
                    />
                    {pickingLine?.suggestedLocationId && (
                      <button
                        type="button"
                        onClick={() => {
                          setPickedLocationId(pickingLine.suggestedLocationId);
                          setPickedLocationCode(pickingLine.suggestedLocationCode ?? 'Manual');
                          setScanStep('case');
                        }}
                        className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-100 active:scale-[0.98] dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                      >
                        <Icon icon={IconHandStop} size="xs" className="mr-1 inline-block" />
                        Skip Scan — Use {pickingLine.suggestedLocationCode}
                      </button>
                    )}
                  </div>
                ) : !pickedLocationCode ? (
                  <div className="rounded bg-fill-secondary px-3 py-2 text-center text-xs text-text-muted">
                    Scan location first
                  </div>
                ) : null}
              </div>

              {/* Divider */}
              <div className="border-t border-border-primary" />

              {/* Step 2: Case */}
              <div className={`p-3 ${scanStep === 'case' ? 'bg-surface-secondary dark:bg-surface-secondary' : !pickedLocationCode ? 'opacity-40' : ''}`}>
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                      caseVerified
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400'
                        : scanStep === 'case'
                          ? 'bg-surface-secondary text-text-primary dark:bg-surface-secondary dark:text-text-primary'
                          : 'bg-fill-secondary text-text-muted'
                    }`}>
                      {caseVerified ? <Icon icon={IconCheck} size="sm" /> : '2'}
                    </span>
                    <span className="text-sm font-semibold">Scan Case</span>
                  </div>
                  {caseVerified && (
                    <span className="text-xs font-semibold text-emerald-600">Verified</span>
                  )}
                </div>
                {scanStep === 'case' && !caseVerified ? (
                  <div className="space-y-2">
                    <ScanInput
                      onScan={handleCaseScan}
                      placeholder="Scan case barcode..."
                      error={duplicateScanError && scanStep === 'case' ? duplicateScanError : undefined}
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setCaseVerified(true)}
                      className="w-full rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-100 active:scale-[0.98] dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300"
                    >
                      <Icon icon={IconHandStop} size="xs" className="mr-1 inline-block" />
                      Skip Scan — Confirm Manually
                    </button>
                  </div>
                ) : caseVerified ? null : (
                  <div className="rounded bg-fill-secondary px-3 py-2 text-center text-xs text-text-muted">
                    Complete step 1 first
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Confirm / Cancel */}
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="h-14 flex-1"
              onClick={() => {
                pickItemMutation.reset();
                pickBottlesMutation.reset();
                setPickingItem(null);
                setPickedLocationId(null);
                setPickedLocationCode('');
                setPickedQuantity(0);
                setCaseVerified(false);
                setScanStep('location');
                setScannedBarcodes(new Set());
                setDuplicateScanError(null);
                setLocationError(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="default"
              className="h-14 flex-[2] text-base font-semibold"
              onClick={confirmPick}
              disabled={
                pickItemMutation.isPending ||
                pickBottlesMutation.isPending ||
                !pickedLocationId ||
                !caseVerified
              }
            >
              <ButtonContent
                iconLeft={
                  pickItemMutation.isPending || pickBottlesMutation.isPending
                    ? IconLoader2
                    : IconCheck
                }
              >
                {pickItemMutation.isPending || pickBottlesMutation.isPending
                  ? 'Saving...'
                  : 'Confirm Pick'}
              </ButtonContent>
            </Button>
          </div>

          {(pickItemMutation.isError || pickBottlesMutation.isError) && (
            <div className="space-y-2">
              <Typography variant="bodyXs" className="block text-center text-red-600">
                {pickItemMutation.error?.message ??
                  pickBottlesMutation.error?.message}
              </Typography>
              {/*
                Back to the bay step without losing the line. The only way out
                was Cancel and start again, and the scans from the failed try
                were still remembered, so the same case label scanned at the
                next bay was refused as already scanned.
              */}
              <Button
                variant="outline"
                className="h-12 w-full"
                onClick={() => {
                  pickItemMutation.reset();
                  pickBottlesMutation.reset();
                  setPickedLocationId(null);
                  setPickedLocationCode('');
                  setCaseVerified(false);
                  setScanStep('location');
                  setScannedBarcodes(new Set());
                  setDuplicateScanError(null);
                  setLocationError(null);
                }}
              >
                Scan a different bay
                {pickingLine?.suggestedLocationCode &&
                pickingLine.suggestedLocationCode !== pickedLocationCode
                  ? ` — go to ${pickingLine.suggestedLocationCode}`
                  : ''}
              </Button>
            </div>
          )}

          {/* Next bay hint */}
          {nextLocationHint && (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-blue-300 bg-blue-50/50 px-3 py-2 dark:bg-blue-900/10">
              <Typography variant="bodyXs" colorRole="muted">
                Next:
              </Typography>
              <Typography variant="bodyXs" className="font-semibold text-blue-600">
                {nextLocationHint}
              </Typography>
              <Typography variant="bodyXs" colorRole="muted" className="truncate">
                {nextItem?.productName?.substring(0, 25)}
              </Typography>
            </div>
          )}
        </div>
      )}

      {/* ── Items List ── */}
      {!pickingItem && data.items.length > 0 && (
        <div className="mt-4">
          <Typography variant="bodyXs" className="mb-2 font-semibold uppercase tracking-wider text-text-muted">
            All Items ({data.progress.pickedItems}/{data.progress.totalItems})
          </Typography>
          <div className="mb-3 h-1.5 w-full overflow-hidden rounded-full bg-fill-secondary">
            <div
              className="h-full rounded-full bg-emerald-500 transition-all"
              style={{
                width: `${data.progress.totalItems > 0 ? (data.progress.pickedItems / data.progress.totalItems) * 100 : 0}%`,
              }}
            />
          </div>
          <Card className="overflow-hidden">
            <CardContent className="p-0">
              {data.items.map((item, idx) => (
                <div
                  key={item.id}
                  /*
                    Tap a line still to pick to make it the current item. The
                    floor picks in whatever order the bays suit, and stepping
                    through Skip one line at a time on a 44-line list was the
                    only way to reach it (Kevin, 19 Dec 2026).
                  */
                  role={item.isPicked ? undefined : 'button'}
                  tabIndex={item.isPicked ? undefined : 0}
                  onClick={item.isPicked ? undefined : () => jumpToItem(item.id)}
                  onKeyDown={
                    item.isPicked
                      ? undefined
                      : (event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            jumpToItem(item.id);
                          }
                        }
                  }
                  className={`flex items-center gap-3 px-3 py-2.5 ${
                    idx > 0 ? 'border-t border-border-primary' : ''
                  } ${
                    item.isPicked
                      ? 'bg-emerald-50/50 dark:bg-emerald-900/5'
                      : `cursor-pointer active:bg-fill-secondary ${
                          currentItem?.id === item.id ? 'bg-fill-secondary ring-2 ring-inset ring-text-primary' : ''
                        }`
                  }`}
                >
                  {/* Status indicator */}
                  <div
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                      item.isPicked
                        ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30'
                        : 'bg-fill-secondary text-text-muted'
                    }`}
                  >
                    {item.isPicked ? (
                      <Icon icon={IconCheck} size="xs" className="text-emerald-600" />
                    ) : (
                      idx + 1
                    )}
                  </div>
                  {/* Product info */}
                  <div className="min-w-0 flex-1">
                    <Typography variant="bodyXs" className={`truncate font-medium ${item.isPicked ? 'line-through opacity-60' : ''}`}>
                      {item.productName}
                    </Typography>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`text-xs ${isCrackPick(item) ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-text-muted'}`}
                      >
                        {item.quantityBottles != null
                          ? `${item.quantityBottles} btl${
                              !isCrackPick(item) && wholeCases(item) > 0
                                ? ` = ${wholeCases(item)} sealed cs`
                                : ''
                            }`
                          : `${item.quantityCases} cs`}
                      </span>
                      {formatCaseConfig(item) &&
                        (isCrackPick(item) ? (
                          <span className="rounded bg-amber-500 px-1 py-px text-[9px] font-bold uppercase text-white">
                            break {formatCaseConfig(item)}
                          </span>
                        ) : (
                          <span className="rounded bg-fill-secondary px-1 py-px text-[9px] font-bold text-text-muted">
                            {formatCaseConfig(item)}
                          </span>
                        ))}
                      {item.suggestedLocationCode && (
                        <span className="rounded bg-fill-secondary px-1 py-px text-xs font-mono font-medium text-text-muted">
                          {item.suggestedLocationCode}
                        </span>
                      )}
                    </div>
                    {/* Every note the office or the system left on the line: held, unresolved, verify, owner's parcel */}
                    {!item.isPicked && item.notes && (
                      <Typography variant="bodyXs" colorRole="muted" className="text-xs">
                        {item.notes}
                      </Typography>
                    )}
                  </div>
                  {!item.isPicked && !(item.pickedQuantity ?? 0) && (
                    <button
                      type="button"
                      disabled={shipShortMutation.isPending}
                      onClick={(event) => {
                        // Not a tap on the row: that would jump to the line instead
                        event.stopPropagation();
                        if (confirmShortId === item.id) shipShortMutation.mutate({ pickListItemId: item.id });
                        else setConfirmShortId(item.id);
                      }}
                      className="shrink-0 rounded-lg border border-border-primary px-2 py-1 text-xs font-medium text-text-muted transition-colors hover:bg-fill-secondary"
                    >
                      {confirmShortId === item.id ? 'Tap again: none left' : 'Not here — ship short'}
                    </button>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {confirmDialog}
    </div>
  );
};

export default WMSPickListDetailPage;
