'use client';

import { IconArrowLeft, IconDeviceFloppy, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { toast } from 'sonner';

import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import Button from '@/app/_ui/components/Button/Button';
import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import Typography from '@/app/_ui/components/Typography/Typography';
import useTRPC from '@/lib/trpc/browser';


import { BELOW_COST_PREFIX, DEFAULT_VALID_DAYS } from '../constants';
import type { QuoteFormState, QuoteLineDraft } from '../types';
import QuoteDraftDialog from './QuoteDraftDialog';
import QuoteLinePicker from './QuoteLinePicker';
import QuoteLinesTable from './QuoteLinesTable';
import QuotePipelineSummary from './QuotePipelineSummary';
import QuoteSettingsPanel from './QuoteSettingsPanel';
import ReasonDialog from './ReasonDialog';
import SalesQuotesList from './SalesQuotesList';
import quoteTotals from '../utils/quoteTotals';

/** Today plus `days` in the UAE, as the date input wants it */
const uaeDatePlus = (days: number) =>
  dubaiToday(new Date(Date.now() + days * 24 * 60 * 60 * 1000));

/** Matches how the recent hand-built quotes were configured. */
const emptyForm = (): QuoteFormState => ({
  slug: '',
  quoteRef: '',
  client: '',
  clientCompany: '',
  contactName: '',
  contactEmail: '',
  eyebrow: 'Indicative Quotation',
  h1: 'Fine Wine Quotation',
  subtitle: '',
  // a quote cannot be published without one, so start with the standard term
  validUntil: uaeDatePlus(DEFAULT_VALID_DAYS),
  promoUntil: '',
  orderUnit: 'bottle',
  bottlesOnly: false,
  offered: true,
  stockStatus: true,
  pcLabel: 'Private Client',
  whLabel: 'UAE Warehouse',
  ibLabel: 'Inbound',
  priceBasis: 'In Bond, UAE',
  title: '',
  extraColLabel: '',
  extraColMultiplier: 1.18,
  gpScenarios: '',
});

/**
 * Self-service quote builder.
 *
 * Lines are selected from the live catalogue (the same data behind
 * /price-list-beta) and rendered with the standard branded template, so a quote
 * built here is identical in look and pricing basis to the ones built by hand.
 *
 * Prices are snapshotted onto the quote when saved. That is deliberate: a quote
 * sent to a client must not silently reprice itself afterwards. Re-add a line
 * to pick up a new price.
 */
/**
 * Turn a validation failure into the name of the wine that caused it
 *
 * A save refused with a raw Zod array — lines, 1, vintage, "expected string to
 * have >=1 characters" — which says nothing about which of thirty lines is at
 * fault or what to do about it. The index is in there; the wine's name is one
 * lookup away.
 */
const describeSaveError = (
  message: string,
  lines: { wine?: string; vintage?: string }[],
) => {
  if (!message.trim().startsWith('[')) return message;

  try {
    const issues = JSON.parse(message) as {
      path: (string | number)[];
      message: string;
    }[];

    const described = issues.slice(0, 3).map((issue) => {
      const index = issue.path.find((part) => typeof part === 'number');
      const field = issue.path[issue.path.length - 1];
      const line = typeof index === 'number' ? lines[index] : undefined;
      const who = line
        ? `${line.wine ?? 'a line'}${line.vintage ? ` ${line.vintage}` : ''}`
        : `line ${typeof index === 'number' ? index + 1 : '?'}`;

      return `${who} — ${String(field)}: ${issue.message}`;
    });

    return `Could not save: ${described.join('; ')}${issues.length > 3 ? ` (and ${issues.length - 3} more)` : ''}`;
  } catch {
    return message;
  }
};

const QuoteBuilderClient = () => {
  const api = useTRPC();
  const queryClient = useQueryClient();

  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState<QuoteFormState>(emptyForm);
  const [lines, setLines] = useState<QuoteLineDraft[]>([]);

  const quotesQuery = useQuery(api.salesQuotes.admin.getMany.queryOptions({}));

  // London in-bond market beside each line, from the Wine Labs snapshot (no credits)
  const lineLwins = [...new Set(lines.map((line) => line.lwin18))].slice(0, 1000);
  const londonQuery = useQuery({
    ...api.wms.admin.stock.pricing.getLondonInBond.queryOptions({ lwin18s: lineLwins }),
    enabled: lineLwins.length > 0,
    retry: false,
    staleTime: 5 * 60_000,
  });

  // Landed cost and today's In Bond beside each line (staff only)
  const pricesQuery = useQuery({
    ...api.salesQuotes.admin.linePrices.queryOptions({ lwin18s: lineLwins }),
    enabled: lineLwins.length > 0,
    staleTime: 5 * 60_000,
  });

  // One wine asked for now, before it goes out on a quote (15 to 30 credits)
  const askLondon = useMutation({
    ...api.wms.admin.stock.pricing.refreshLondonInBond.mutationOptions(),
    onSuccess: ({ status }) => {
      void queryClient.invalidateQueries({
        queryKey: api.wms.admin.stock.pricing.getLondonInBond.queryKey(),
      });
      toast.success(
        status === 'priced' ? 'London price updated' : 'Not listed on the London exchanges',
      );
    },
    onError: (error) => toast.error(error.message),
  });

  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: api.salesQuotes.admin.getMany.queryKey({}),
    });

  const save = useMutation({
    ...api.salesQuotes.admin.save.mutationOptions(),
    onSuccess: (saved) => {
      toast.success('Quote saved');
      // a new quote's slug comes back with its random suffix
      setForm((current) => ({ ...current, id: saved.id, slug: saved.slug }));
      void invalidate();
    },
    onError: (error) => toast.error(describeSaveError(error.message, lines)),
  });

  // the open quote being marked lost, waiting on its reason
  const [lostFor, setLostFor] = useState<string | null>(null);
  const markLost = useMutation({
    ...api.salesQuotes.admin.markLost.mutationOptions(),
    onSuccess: () => {
      setLostFor(null);
      toast.success('Quote marked lost and taken down');
      void invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  // the accepted quote whose Zoho draft is being created
  const [draftFor, setDraftFor] = useState<string | null>(null);
  const draftQuote = quotesQuery.data?.find((quote) => quote.id === draftFor);

  // a quote refused for a below-cost line, waiting on a typed reason
  const [belowCost, setBelowCost] = useState<{ id: string; message: string } | null>(null);

  const setStatus = useMutation({
    ...api.salesQuotes.admin.setStatus.mutationOptions(),
    onSuccess: (updated) => {
      setBelowCost(null);
      toast.success(
        updated.status === 'published' ? 'Quote published' : 'Quote unpublished',
      );
      void invalidate();
    },
    onError: (error, variables) => {
      if (error.message.startsWith(BELOW_COST_PREFIX)) {
        setBelowCost({ id: variables.id, message: error.message });
        return;
      }
      toast.error(error.message);
    },
  });

  const remove = useMutation({
    ...api.salesQuotes.admin.delete.mutationOptions(),
    onSuccess: () => {
      toast.success('Quote deleted');
      void invalidate();
    },
    onError: (error) => toast.error(error.message),
  });

  const openQuote = async (id: string) => {
    const quote = await queryClient.fetchQuery(
      api.salesQuotes.admin.getOne.queryOptions({ id }),
    );

    if (!quote) return;

    const options = quote.options ?? {};
    setForm({
      id: quote.id,
      slug: quote.slug,
      quoteRef: quote.quoteRef,
      client: quote.client,
      clientCompany: quote.clientCompany ?? '',
      contactName: quote.contactName ?? '',
      contactEmail: quote.contactEmail ?? '',
      eyebrow: quote.eyebrow,
      h1: quote.h1,
      subtitle: quote.subtitle ?? '',
      validUntil: quote.validUntil ?? '',
      promoUntil: quote.promoUntil ?? '',
      orderUnit: options.orderUnit ?? 'bottle',
      bottlesOnly: !!options.bottlesOnly,
      offered: !!options.offered,
      stockStatus: !!options.stockStatus,
      pcLabel: options.pcLabel ?? 'Private Client',
      whLabel: options.whLabel ?? 'UAE Warehouse',
      ibLabel: options.ibLabel ?? 'Inbound',
      priceBasis: options.priceBasis ?? 'In Bond, UAE',
      title: options.title ?? '',
      extraColLabel: options.extraCol?.label ?? '',
      extraColMultiplier: options.extraCol?.multiplier ?? 1.18,
      gpScenarios: (options.gpScenarios ?? [])
        .map((gp) => String(Math.round(gp * 100)))
        .join(', '),
    });
    setLines(quote.lines as QuoteLineDraft[]);
    setIsEditing(true);
  };

  const handleSave = () => {
    if (!form.client.trim() || !form.quoteRef.trim() || !form.slug.trim()) {
      toast.error('Client, quote ref and slug are all required');
      return;
    }

    if (!lines.length) {
      toast.error('Add at least one line');
      return;
    }

    // sections keep the order they first appear in, so the builder's ordering
    // is what the client sees
    const regionOrder = [...new Set(lines.map((line) => line.region))];

    // "20, 25" -> [0.2, 0.25]; anything not a sane percentage is dropped
    const gpScenarios = form.gpScenarios
      .split(',')
      .map((part) => Number(part.trim().replace('%', '')))
      .filter((pct) => pct > 0 && pct < 100)
      .map((pct) => Math.round(pct) / 100);

    save.mutate({
      id: form.id,
      slug: form.slug,
      quoteRef: form.quoteRef,
      client: form.client,
      clientCompany: form.clientCompany || undefined,
      contactName: form.contactName || undefined,
      contactEmail: form.contactEmail || undefined,
      eyebrow: form.eyebrow,
      h1: form.h1,
      subtitle: form.subtitle || undefined,
      validUntil: form.validUntil || undefined,
      promoUntil: form.promoUntil || undefined,
      lines,
      options: {
        orderUnit: form.orderUnit,
        bottlesOnly: form.bottlesOnly,
        offered: form.offered,
        stockStatus: form.stockStatus,
        pcLabel: form.pcLabel,
        whLabel: form.whLabel,
        ibLabel: form.ibLabel,
        priceBasis: form.priceBasis,
        title: form.title || undefined,
        extraCol: form.extraColLabel.trim()
          ? {
              label: form.extraColLabel.trim(),
              multiplier: form.extraColMultiplier || 1,
            }
          : undefined,
        gpScenarios: gpScenarios.length ? gpScenarios : undefined,
        regionOrder,
      },
    });
  };

  const copyLink = (slug: string) => {
    const url = `${window.location.origin}/q/${slug}`;
    void navigator.clipboard.writeText(url);
    toast.success('Link copied');
  };

  const chosen = useMemo(
    () => new Set(lines.map((line) => line.lwin18)),
    [lines],
  );

  // the same sum the dashboard stores, so the two can never disagree
  const totals = useMemo(
    () => quoteTotals(lines, form.orderUnit),
    [lines, form.orderUnit],
  );

  if (!isEditing) {
    return (
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <Typography variant="bodySm" colorRole="muted" asChild>
            <p>
              {quotesQuery.data?.length ?? 0} quote
              {quotesQuery.data?.length === 1 ? '' : 's'}
            </p>
          </Typography>
          <Button
            colorRole="brand"
            onClick={() => {
              setForm(emptyForm());
              setLines([]);
              setIsEditing(true);
            }}
          >
            <IconPlus className="mr-1 size-4" />
            New quote
          </Button>
        </div>

        <QuotePipelineSummary
          quotes={quotesQuery.data ?? []}
          awaitingDraft={
            (quotesQuery.data ?? []).filter(
              (quote) => quote.options?.acceptance && !quote.options?.zohoDraft,
            ).length
          }
        />

        <SalesQuotesList
          quotes={quotesQuery.data ?? []}
          today={dubaiToday()}
          isBusy={setStatus.isPending || remove.isPending}
          onEdit={(id) => void openQuote(id)}
          onSetStatus={(id, status) => setStatus.mutate({ id, status })}
          onDelete={(id) => remove.mutate({ id })}
          onCopyLink={copyLink}
          onCreateDraft={(id) => setDraftFor(id)}
          onMarkLost={(id) => setLostFor(id)}
        />

        {lostFor ? (
          <ReasonDialog
            title="Mark this quote lost?"
            detail="The link is taken down. Publishing it again reopens it."
            label="Why was it lost?"
            placeholder="e.g. Bought elsewhere on price; vintage not wanted"
            confirmLabel="Mark lost"
            isBusy={markLost.isPending}
            onConfirm={(reason) => markLost.mutate({ id: lostFor, reason })}
            onClose={() => setLostFor(null)}
          />
        ) : null}

        {draftQuote?.options?.acceptance ? (
          <QuoteDraftDialog
            quoteId={draftQuote.id}
            quoteRef={draftQuote.quoteRef}
            customerName={draftQuote.clientCompany || draftQuote.client}
            acceptance={draftQuote.options.acceptance}
            onDone={() => {
              setDraftFor(null);
              void invalidate();
            }}
            onClose={() => setDraftFor(null)}
          />
        ) : null}

        {belowCost ? (
          <ReasonDialog
            title="Publish below cost?"
            detail={belowCost.message}
            label="Reason (kept on the quote, staff only)"
            placeholder="e.g. Clearance of the last cases, agreed with Kevin"
            confirmLabel="Publish anyway"
            isBusy={setStatus.isPending}
            onConfirm={(reason) =>
              setStatus.mutate({
                id: belowCost.id,
                status: 'published',
                belowCostReason: reason,
              })
            }
            onClose={() => setBelowCost(null)}
          />
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          colorRole="muted"
          variant="ghost"
          onClick={() => setIsEditing(false)}
        >
          <IconArrowLeft className="mr-1 size-4" />
          All quotes
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Typography variant="bodyXs" colorRole="muted" asChild>
            <span>
              {lines.length} lines · {totals.bottles} btl offered ·{' '}
              ${Math.round(totals.usd).toLocaleString()} pre-filled
            </span>
          </Typography>

          {form.id ? (
            <Button colorRole="muted" variant="outline" asChild>
              <a
                href={`/q/${form.slug}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Preview
              </a>
            </Button>
          ) : null}

          <Button
            colorRole="brand"
            isDisabled={save.isPending}
            onClick={handleSave}
          >
            <IconDeviceFloppy className="mr-1 size-4" />
            {save.isPending ? 'Saving…' : 'Save'}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardContent className="space-y-4">
            <Typography variant="bodySm" asChild>
              <p className="font-semibold">Quote details</p>
            </Typography>
            <QuoteSettingsPanel
              form={form}
              onChange={(patch) =>
                setForm((current) => ({ ...current, ...patch }))
              }
            />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="space-y-4">
            <Typography variant="bodySm" asChild>
              <p className="font-semibold">Add lines</p>
            </Typography>
            <QuoteLinePicker
              chosen={chosen}
              onAdd={(line) => setLines((current) => [...current, line])}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardContent className="space-y-3">
          <Typography variant="bodySm" asChild>
            <p className="font-semibold">Lines on this quote</p>
          </Typography>
          <QuoteLinesTable
            lines={lines}
            orderUnit={form.orderUnit}
            london={londonQuery.data?.prices ?? {}}
            prices={pricesQuery.data ?? {}}
            askingLondon={askLondon.isPending ? askLondon.variables?.lwin18 : undefined}
            onAskLondon={(lwin18) => askLondon.mutate({ lwin18 })}
            onChange={(index, patch) =>
              setLines((current) =>
                current.map((line, i) =>
                  i === index ? { ...line, ...patch } : line,
                ),
              )
            }
            onRemove={(index) =>
              setLines((current) => current.filter((_, i) => i !== index))
            }
          />
        </CardContent>
      </Card>
    </div>
  );
};

export default QuoteBuilderClient;
