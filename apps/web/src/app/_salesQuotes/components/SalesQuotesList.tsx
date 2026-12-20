'use client';

import {
  IconCopy,
  IconExternalLink,
  IconPencil,
  IconTrash,
  IconWorld,
  IconWorldOff,
} from '@tabler/icons-react';

import Badge from '@/app/_ui/components/Badge/Badge';
import Button from '@/app/_ui/components/Button/Button';
import Typography from '@/app/_ui/components/Typography/Typography';
import type { SalesQuoteOptions } from '@/database/schema';

import quoteStage, { STAGE_LABEL, STAGE_TONE } from '../utils/quoteStage';

export interface SalesQuoteRow {
  id: string;
  slug: string;
  status: 'draft' | 'published' | 'archived';
  quoteRef: string;
  client: string;
  clientCompany: string | null;
  validUntil: string | null;
  totalBottles: number;
  totalUsd: number;
  publishedAt: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  options: SalesQuoteOptions;
}

export interface SalesQuotesListProps {
  quotes: SalesQuoteRow[];
  /** Today in the UAE, yyyy-MM-dd */
  today: string;
  isBusy: boolean;
  onEdit: (id: string) => void;
  onSetStatus: (id: string, status: 'draft' | 'published') => void;
  onDelete: (id: string) => void;
  onCopyLink: (slug: string) => void;
  /** Open the acceptance and create its Zoho draft */
  onCreateDraft: (id: string) => void;
  onMarkLost: (id: string) => void;
}

const DAY = 24 * 60 * 60 * 1000;

/** Whole days since a moment, or null */
const daysSince = (at: Date | string | null | undefined) =>
  at ? Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / DAY)) : null;

const ageText = (days: number | null) =>
  days == null ? '' : days === 0 ? 'today' : days === 1 ? '1 day ago' : `${days} days ago`;

/**
 * Every quote the team has built, newest edit first, with where each stands
 *
 * Each row reads: the stage (sent, viewed, accepted, Zoho draft, lost,
 * expired), the value (what the client accepted once they have, else what was
 * pre-filled), and how long since it went out. The next step sits on the row:
 * create the Zoho draft for an accepted quote, mark an open one lost.
 */
const SalesQuotesList = ({
  quotes,
  today,
  isBusy,
  onEdit,
  onSetStatus,
  onDelete,
  onCopyLink,
  onCreateDraft,
  onMarkLost,
}: SalesQuotesListProps) => {
  if (!quotes.length) {
    return (
      <div className="rounded-lg border border-dashed border-border-muted px-4 py-12 text-center">
        <Typography variant="bodySm" colorRole="muted" asChild>
          <p>No quotes yet. Create one to get started.</p>
        </Typography>
      </div>
    );
  }

  return (
    <div className="divide-y divide-border-muted rounded-lg border border-border-muted">
      {quotes.map((quote) => {
        const isPublished = quote.status === 'published';
        const options = quote.options ?? {};
        const stage = quoteStage(quote, today);
        const accepted = options.acceptance;
        const draft = options.zohoDraft;
        const sentAt = options.sentAt ?? quote.publishedAt;
        const age = daysSince(sentAt ?? quote.createdAt);
        const value = accepted ? accepted.totalUsd : quote.totalUsd;
        const isOpen = stage === 'sent' || stage === 'viewed' || stage === 'expired';

        const detail = [
          quote.quoteRef,
          `$${Math.round(value).toLocaleString()}${accepted ? ' accepted' : ''}`,
          `${quote.totalBottles} btl`,
          `${sentAt ? 'sent' : 'created'} ${ageText(age)}`,
          options.viewCount ? `${options.viewCount} view${options.viewCount === 1 ? '' : 's'}` : null,
          quote.validUntil ? `valid to ${quote.validUntil}` : null,
        ].filter(Boolean);

        return (
          <div key={quote.id} className="flex flex-wrap items-center gap-3 px-3 py-3">
            <Badge colorRole={STAGE_TONE[stage]}>{STAGE_LABEL[stage]}</Badge>

            <div className="min-w-48 flex-1">
              <Typography variant="bodySm" asChild>
                <p className="truncate">
                  {quote.client}
                  {quote.clientCompany ? (
                    <span className="text-text-muted"> · {quote.clientCompany}</span>
                  ) : null}
                </p>
              </Typography>
              <Typography variant="bodyXs" colorRole="muted" asChild>
                <p className="truncate tabular-nums">{detail.join(' · ')}</p>
              </Typography>
              {accepted && !draft ? (
                <Typography variant="bodyXs" colorRole="muted" asChild>
                  <p className="truncate">Accepted by {accepted.acceptedBy}</p>
                </Typography>
              ) : null}
              {options.lost ? (
                <Typography variant="bodyXs" colorRole="muted" asChild>
                  <p className="truncate">Lost: {options.lost.reason}</p>
                </Typography>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-1">
              {accepted && !draft ? (
                <Button size="sm" colorRole="brand" onClick={() => onCreateDraft(quote.id)}>
                  Create Zoho draft
                </Button>
              ) : null}
              {draft ? (
                <Badge colorRole="muted">{draft.salesOrderNumber ?? 'Zoho draft'}</Badge>
              ) : null}

              <Button size="sm" colorRole="muted" variant="outline" onClick={() => onEdit(quote.id)}>
                <IconPencil className="mr-1 size-3.5" />
                Edit
              </Button>

              <Button
                size="sm"
                colorRole="muted"
                variant="ghost"
                onClick={() => onCopyLink(quote.slug)}
                aria-label="Copy link"
              >
                <IconCopy className="size-3.5" />
              </Button>

              <Button size="sm" colorRole="muted" variant="ghost" asChild>
                <a
                  href={`/q/${quote.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Open quote"
                >
                  <IconExternalLink className="size-3.5" />
                </a>
              </Button>

              {isOpen && !accepted ? (
                <Button
                  size="sm"
                  colorRole="muted"
                  variant="ghost"
                  isDisabled={isBusy}
                  onClick={() => onMarkLost(quote.id)}
                >
                  Mark lost
                </Button>
              ) : null}

              <Button
                size="sm"
                colorRole={isPublished ? 'muted' : 'brand'}
                variant={isPublished ? 'outline' : 'default'}
                isDisabled={isBusy}
                onClick={() => onSetStatus(quote.id, isPublished ? 'draft' : 'published')}
              >
                {isPublished ? (
                  <>
                    <IconWorldOff className="mr-1 size-3.5" />
                    Unpublish
                  </>
                ) : (
                  <>
                    <IconWorld className="mr-1 size-3.5" />
                    Publish
                  </>
                )}
              </Button>

              {!isPublished ? (
                <Button
                  size="sm"
                  colorRole="danger"
                  variant="ghost"
                  isDisabled={isBusy}
                  onClick={() => onDelete(quote.id)}
                  aria-label="Delete quote"
                >
                  <IconTrash className="size-3.5" />
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export default SalesQuotesList;
