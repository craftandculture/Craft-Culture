'use client';

import {
  IconAnchor,
  IconBox,
  IconChevronLeft,
  IconChevronRight,
  IconCloudDownload,
  IconLoader2,
  IconPlane,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconShip,
  IconTruck,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useSearchParams } from 'next/navigation';
import { Fragment, Suspense, useRef, useState } from 'react';
import { toast } from 'sonner';

import FinishedSwitches from '@/app/_logistics/components/FinishedSwitches';
import LogUpdateSheet, { type LogUpdateSheetShipment } from '@/app/_logistics/components/LogUpdateSheet';
import ShipmentDueTiles, { type ShipmentDueTileKey } from '@/app/_logistics/components/ShipmentDueTiles';
import ShipmentPartyMark from '@/app/_logistics/components/ShipmentPartyMark';
import ShipmentStatusBadge from '@/app/_logistics/components/ShipmentStatusBadge';
import ShipmentTypeBadge, { type ShipmentType, shipmentTypeConfig } from '@/app/_logistics/components/ShipmentTypeBadge';
import useShowFinished from '@/app/_logistics/hooks/useShowFinished';
import type { ShipmentStageGroup } from '@/app/_logistics/schemas/getShipmentsSchema';
import displayCase from '@/app/_logistics/utils/displayCase';
import { SHIPMENT_DUE_KEYS, type ShipmentDue } from '@/app/_logistics/utils/shipmentDueKeys';
import { SHIPMENT_PRIORITY_GROUPS, type ShipmentPriorityGroup } from '@/app/_logistics/utils/shipmentPriorityGroups';
import shipmentRouteStops from '@/app/_logistics/utils/shipmentRouteStops';
import Button from '@/app/_ui/components/Button/Button';
import Icon from '@/app/_ui/components/Icon/Icon';
import type { logisticsTransportMode } from '@/database/schema';
import useTRPC from '@/lib/trpc/browser';

type TransportMode = (typeof logisticsTransportMode.enumValues)[number];

const PAGE_SIZE = 50;

const transportModeIcons: Record<TransportMode, typeof IconShip> = {
  sea_fcl: IconShip,
  sea_lcl: IconAnchor,
  air: IconPlane,
  road: IconTruck,
};

/** Where shipments are, as the Status menu offers it */
const STAGES: { key: ShipmentStageGroup; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'on_the_way', label: 'On the way' },
  { key: 'port_customs', label: 'Port or customs' },
  { key: 'warehouse', label: 'At warehouse' },
  { key: 'done', label: 'Delivered' },
  { key: 'draft', label: 'Drafts' },
  { key: 'cancelled', label: 'Cancelled' },
];

// Re-export is no longer offered: mainland transfers took its place. Old ones still show under All types.
const TYPES: ShipmentType[] = ['inbound', 'outbound', 'mainland_transfer'];

const HOUR = 60 * 60 * 1000;

/** How long since news was logged, and how worried to be about it */
const freshness = (at: Date | string) => {
  const hours = (Date.now() - new Date(at).getTime()) / HOUR;
  const label = hours < 1 ? 'just now' : hours < 24 ? `${Math.floor(hours)}h ago` : `${Math.floor(hours / 24)}d ago`;
  const tone = hours < 24 ? 'bg-emerald-500' : hours < 48 ? 'bg-amber-500' : 'bg-red-600';
  return { label, tone, stale: hours >= 48 };
};

/** Statuses where news is still expected; once at the warehouse, receiving takes over */
const AWAITING = new Set(['draft', 'booked', 'picked_up', 'in_transit', 'arrived_port', 'customs_clearance', 'cleared']);

/** Its ETA has passed with no arrival logged, as the Late tile counts it */
const isLate = (s: { status: string; eta: Date | null; ata: Date | null }) =>
  AWAITING.has(s.status) && !s.ata && !!s.eta && new Date(s.eta) < new Date();

/**
 * Shipments list
 *
 * Opens on live work in priority groups (late or quiet first, then this
 * week, on the way, warehouse, drafts folded); delivered and cancelled come
 * back with a switch each, remembered per browser. Tiles filter by timing, pills by type, and the search covers
 * numbers, references, partner, supplier and wine. Filters live in the URL so
 * Back and shared links keep them. Export jobs and mainland transfers open on
 * their export job, where the team works them.
 */
const ShipmentsList = () => {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const pathname = usePathname();
  const params = useSearchParams();

  const stage = (params.get('stage') as ShipmentStageGroup | null) ?? undefined;
  const type = (params.get('type') as ShipmentType | null) ?? undefined;
  // Priority unless another order was picked: live work in the order it needs doing
  const sortParam = params.get('sort');
  const sort = sortParam === 'eta' ? 'eta' : sortParam === 'newest' ? 'newest' : 'priority';
  const page = Math.max(0, Number(params.get('page') ?? 0) || 0);
  const search = params.get('q') ?? '';
  const owner = params.get('owner') ?? undefined;
  const mine = owner === 'me';
  const noNews = params.get('news') === 'none';
  const dueParam = params.get('due');
  const due = SHIPMENT_DUE_KEYS.includes(dueParam as ShipmentDue) ? (dueParam as ShipmentDue) : undefined;

  const [typed, setTyped] = useState(search);
  const [updating, setUpdating] = useState<LogUpdateSheetShipment | null>(null);
  const [show, setShow] = useShowFinished('logistics.shipments');
  const [draftsOpen, setDraftsOpen] = useState(false);
  /*
    Live work only unless a switch brings finished jobs back. A Status pick
    overrides the switches, and a search looks through everything, so an old
    job is always one search away.
  */
  const stages =
    stage || search
      ? undefined
      : (['active', ...(show.delivered ? ['done'] : []), ...(show.cancelled ? ['cancelled'] : [])] as ShipmentStageGroup[]);

  const setParam = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (!('page' in changes)) next.delete('page');
    const qs = next.toString();
    /*
      The browser's own history, not router.replace: Next keeps useSearchParams
      in step with it, and it skips the server round trip that made each chip
      take a moment to light up.
    */
    window.history.replaceState(null, '', qs ? `${pathname}?${qs}` : pathname);
  };

  // Search runs once typing pauses, not on every key
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onType = (value: string) => {
    setTyped(value);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setParam({ q: value.trim() || null }), 300);
  };

  const { data, isLoading, refetch, isFetching } = useQuery({
    ...api.logistics.admin.getMany.queryOptions({
      limit: PAGE_SIZE,
      cursor: page * PAGE_SIZE,
      search: search || undefined,
      stage,
      stages,
      due,
      type,
      sort,
      owner,
      noNews: noNews || undefined,
    }),
    placeholderData: (prev) => prev,
  });

  const { mutate: syncHillebrand, isPending: isSyncing } = useMutation({
    ...api.logistics.admin.syncHillebrand.mutationOptions(),
    onSuccess: (result) => {
      toast.success(`Synced ${result.created} new, ${result.updated} updated shipments`);
      void queryClient.invalidateQueries({ queryKey: [['logistics', 'admin', 'getMany']] });
    },
    onError: (error) => toast.error(error.message || 'Failed to sync with Hillebrand'),
  });

  const shipments = data?.data ?? [];
  const totalCount = data?.meta.totalCount ?? 0;
  const counts = data?.meta.stageCounts;
  const activeTile: ShipmentDueTileKey | null = noNews ? 'no_news' : (due ?? null);
  // One timing tile at a time; pressing the lit one clears it
  const pickTile = (key: ShipmentDueTileKey) =>
    activeTile === key
      ? setParam({ due: null, news: null })
      : key === 'no_news'
        ? setParam({ due: null, news: 'none' })
        : setParam({ due: key, news: null, sort: key === 'arrives_7d' ? 'eta' : params.get('sort') });
  const pages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div className="container mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-5">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <div className="mb-1 flex items-center gap-1.5 text-sm text-text-muted">
              <Link href="/platform/admin/logistics" className="transition-colors hover:text-text-primary">
                Logistics
              </Link>
              <IconChevronRight className="size-4" />
              <span className="text-text-primary">Shipments</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-text-primary">Shipments</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => syncHillebrand()} disabled={isSyncing} title="Sync shipments from Hillebrand">
              <Icon icon={IconCloudDownload} size="sm" className={isSyncing ? 'animate-pulse' : ''} />
              <span className="ml-1 hidden sm:inline">Hillebrand</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching} title="Refresh">
              <Icon icon={IconRefresh} size="sm" className={isFetching ? 'animate-spin' : ''} />
            </Button>
            <Button variant="outline" size="sm" asChild>
              <Link href="/platform/admin/logistics/groups">
                <IconBox size={16} /> <span className="ml-1">Groups</span>
              </Link>
            </Button>
            <Link
              href="/platform/admin/logistics/shipments/new"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-text-primary px-3.5 text-sm font-medium text-surface-primary transition-opacity hover:opacity-90"
            >
              <IconPlus size={16} /> New shipment
            </Link>
          </div>
        </div>

        {/* Timing tiles: counted across all shipments matching the search and type */}
        <ShipmentDueTiles counts={data?.meta.dueCounts} active={activeTile} onPick={pickTile} />

        {/* Search, type and sort */}
        <div className="space-y-3">
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
            <input
              value={typed}
              onChange={(e) => onType(e.target.value)}
              placeholder="Search number, reference, partner, supplier or wine"
              className="h-11 w-full rounded-xl border border-border-muted bg-surface-primary pl-10 pr-3 text-sm text-text-primary shadow-sm placeholder:text-text-muted focus:border-text-primary focus:outline-none"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1.5 overflow-x-auto">
              {/* An owner's own list: the board the team keeps each day */}
              <button
                type="button"
                onClick={() => setParam({ owner: owner ? null : 'me' })}
                className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  owner ? 'bg-text-primary text-surface-primary' : 'bg-surface-secondary text-text-muted hover:text-text-primary'
                }`}
              >
                {owner && !mine ? 'One person’s actions ×' : 'My actions'}
              </button>
              <span className="mx-0.5 h-5 w-px shrink-0 self-center bg-border-muted" aria-hidden />
              {([undefined, ...TYPES] as (ShipmentType | undefined)[]).map((t) => {
                const active = type === t;
                return (
                  <button
                    key={t ?? 'all'}
                    type="button"
                    onClick={() => setParam({ type: t ?? null })}
                    className={`inline-flex shrink-0 items-center rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      active ? 'bg-text-primary text-surface-primary' : 'bg-surface-secondary text-text-muted hover:text-text-primary'
                    }`}
                  >
                    {t ? shipmentTypeConfig[t].label : 'All types'}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
              {!stage && !search && (
                <>
                  <FinishedSwitches show={show} onChange={setShow} counts={{ delivered: counts?.done, cancelled: counts?.cancelled }} />
                  <span className="mx-0.5 h-5 w-px bg-border-muted" aria-hidden />
                </>
              )}
              <span>{isLoading ? 'Loading…' : `${totalCount} shipment${totalCount === 1 ? '' : 's'}`}</span>
              <span>·</span>
              <label htmlFor="stage">Status</label>
              <select
                id="stage"
                value={stage ?? ''}
                onChange={(e) => setParam({ stage: e.target.value || null })}
                className="h-8 rounded-lg border border-border-muted bg-surface-primary px-2 text-xs text-text-primary"
              >
                <option value="">{search ? 'All' : 'Live'}</option>
                {STAGES.map((st) => (
                  <option key={st.key} value={st.key}>
                    {st.label} ({counts ? counts[st.key] : '–'})
                  </option>
                ))}
              </select>
              <label htmlFor="sort">Sort</label>
              <select
                id="sort"
                value={sort}
                onChange={(e) => setParam({ sort: e.target.value === 'priority' ? null : e.target.value })}
                className="h-8 rounded-lg border border-border-muted bg-surface-primary px-2 text-xs text-text-primary"
              >
                <option value="priority">Priority</option>
                <option value="newest">Newest first</option>
                <option value="eta">Arriving soonest</option>
              </select>
            </div>
          </div>
        </div>

        {/* List */}
        <section className="overflow-hidden rounded-xl border border-border-muted bg-surface-primary">
          {isLoading ? (
            <div className="flex justify-center p-12">
              <IconLoader2 className="size-6 animate-spin text-text-muted" />
            </div>
          ) : shipments.length === 0 ? (
            <p className="px-4 py-12 text-center text-sm text-text-muted">
              {owner
                ? `Nothing is waiting on ${mine ? 'you' : 'them'}.`
                : search || stage || type || noNews || due
                  ? 'No shipments match. Clear a filter or change the search.'
                  : 'No live shipments. Turn on Delivered, or search, to find finished ones.'}
            </p>
          ) : (
            <ul className={`divide-y divide-text-muted/25 transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
              {shipments.map((shipment, i) => {
                const group = shipment.priorityGroup as ShipmentPriorityGroup;
                const heading =
                  sort === 'priority' && (i === 0 || shipments[i - 1]?.priorityGroup !== group)
                    ? SHIPMENT_PRIORITY_GROUPS.find((g) => g.key === group)
                    : null;
                const inGroup = heading ? shipments.filter((s) => s.priorityGroup === group).length : 0;
                // Drafts sit folded at the bottom of the priority view until opened
                const folded = sort === 'priority' && group === 'draft' && !draftsOpen;
                const finished = group === 'done' || group === 'cancelled';
                const ModeIcon = transportModeIcons[shipment.transportMode] ?? IconShip;
                const [origin, departure, arrival, end] = shipmentRouteStops(shipment);
                // Only export jobs have the exports screen; an import job opens as a shipment
                const href = shipment.jobKind === 'export'
                  ? `/platform/admin/logistics/exports/${shipment.id}`
                  : `/platform/admin/logistics/shipments/${shipment.id}`;
                const news = AWAITING.has(shipment.status)
                  ? freshness(shipment.lastUpdateAt ?? shipment.createdAt)
                  : null;
                const late = shipment.status !== 'cancelled' && isLate(shipment);
                const title = displayCase(shipment.name ?? shipment.partyName) ?? `${origin?.place} → ${arrival?.place}`;
                const party = shipment.name ? displayCase(shipment.partyName) : null;
                return (
                  <Fragment key={shipment.id}>
                    {heading && (
                      <li className="bg-surface-secondary/60">
                        <button
                          type="button"
                          disabled={group !== 'draft'}
                          onClick={() => setDraftsOpen((open) => !open)}
                          className="flex w-full items-baseline gap-2 px-4 py-2 text-left sm:px-5"
                        >
                          <span
                            className={`text-xs font-semibold uppercase tracking-wide ${group === 'now' ? 'text-red-700 dark:text-red-400' : 'text-text-primary'}`}
                          >
                            {heading.label}
                          </span>
                          <span className="rounded-full bg-surface-primary px-1.5 text-xs tabular-nums text-text-muted ring-1 ring-border-muted">
                            {inGroup}
                          </span>
                          <span className="truncate text-xs text-text-muted">{heading.hint}</span>
                          {group === 'draft' && (
                            <span className="ml-auto shrink-0 text-xs font-medium text-text-muted">{draftsOpen ? 'Hide' : 'Show'}</span>
                          )}
                        </button>
                      </li>
                    )}
                    {!folded && (
                      <li className={late ? 'bg-red-50/40 dark:bg-red-500/5' : finished ? 'opacity-60' : undefined}>
                        <div className="grid gap-x-5 gap-y-2 px-4 py-2.5 sm:px-5 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_minmax(0,15rem)_4.5rem_auto] lg:items-center">
                          <Link href={href} className="flex min-w-0 items-center gap-2.5 hover:opacity-80">
                            <ShipmentPartyMark type={shipment.type} logoUrl={shipment.partyLogoUrl} name={shipment.partyName} icon={ModeIcon} />
                            <span className="min-w-0">
                              <span className="flex min-w-0 items-baseline gap-2">
                                <span className="shrink-0 font-mono text-xs text-text-muted">{shipment.jobNumber ?? shipment.shipmentNumber}</span>
                                <span className="truncate text-sm font-semibold text-text-primary">{title}</span>
                              </span>
                              <span className="mt-0.5 flex min-w-0 items-center gap-1.5">
                                <ShipmentStatusBadge status={shipment.status} />
                                {shipment.type !== 'inbound' && <ShipmentTypeBadge type={shipment.type} />}
                                {party && <span className="truncate text-xs text-text-muted">{party}</span>}
                              </span>
                            </span>
                          </Link>
                          <Link href={href} className="min-w-0 hover:opacity-80">
                            <span className="block truncate text-sm font-medium text-text-primary">
                              {origin?.place} <span className="text-text-muted">→</span> {end?.place ?? arrival?.place}
                            </span>
                            <span className="block truncate text-xs text-text-muted">
                              {[departure?.place, departure?.date, arrival?.date, end?.date].filter(Boolean).join(' · ')}
                            </span>
                          </Link>
                          <div className="min-w-0 text-xs">
                            {shipment.nextAction && (
                              <span className="block truncate text-text-primary" title={shipment.nextAction}>
                                Next: {shipment.nextAction}
                                {shipment.actionOwnerName && (
                                  <span className="text-text-muted"> ({shipment.actionOwnerName.split(' ')[0]})</span>
                                )}
                              </span>
                            )}
                            {news && (
                              <span className={`inline-flex items-center gap-1 ${news.stale ? 'font-semibold text-red-700 dark:text-red-400' : 'text-text-muted'}`}>
                                <span className={`size-1.5 rounded-full ${news.tone}`} aria-hidden />
                                {news.stale ? `No news ${news.label.replace(' ago', '')}` : `News ${news.label}`}
                              </span>
                            )}
                          </div>
                          <span className="text-right text-xs tabular-nums text-text-muted lg:text-right">
                            {shipment.totalCases > 0 ? (
                              <>
                                <span className="block text-sm font-semibold text-text-primary">
                                  {shipment.totalCases} {shipment.totalCases === 1 ? 'case' : 'cases'}
                                </span>
                                {shipment.totalBottles} btl
                              </>
                            ) : (
                              'No cases yet'
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() => setUpdating(shipment)}
                            className="h-8 shrink-0 justify-self-end rounded-lg border border-border-muted bg-surface-primary px-3 text-xs font-semibold text-text-primary transition-colors hover:border-text-primary"
                          >
                            Update
                          </button>
                        </div>
                      </li>
                    )}
                  </Fragment>
                );
              })}
            </ul>
          )}
        </section>

        {pages > 1 ? (
          <div className="flex items-center justify-end gap-2 text-sm text-text-muted">
            <span>
              Page {page + 1} of {pages}
            </span>
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => setParam({ page: page - 1 ? String(page - 1) : null })}>
              <IconChevronLeft size={16} />
            </Button>
            <Button variant="outline" size="sm" disabled={page + 1 >= pages} onClick={() => setParam({ page: String(page + 1) })}>
              <IconChevronRight size={16} />
            </Button>
          </div>
        ) : null}
      </div>

      <LogUpdateSheet shipment={updating} onClose={() => setUpdating(null)} />
    </div>
  );
};

/** useSearchParams needs a Suspense boundary on a client page */
const ShipmentsListPage = () => (
  <Suspense fallback={null}>
    <ShipmentsList />
  </Suspense>
);

export default ShipmentsListPage;
