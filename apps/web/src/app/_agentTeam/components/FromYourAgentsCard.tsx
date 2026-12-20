'use client';

import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import Link from 'next/link';
import { useState } from 'react';

import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import useTRPC from '@/lib/trpc/browser';

import type { AgentReportItem } from '../schemas/agentReportSchema';

type Item = AgentReportItem & { agent: string };

const ItemRow = ({ item }: { item: Item }) => {
  const body = (
    <>
      <span className="mt-1.5 size-2 shrink-0 rounded-full bg-text-primary" />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold">{item.title}</span>
        {item.detail && <span className="block text-[12px] text-text-muted">{item.detail}</span>}
        {item.suggestion && <span className="block text-[12px]">Suggested: {item.suggestion}</span>}
      </span>
      <span className="shrink-0 text-[11px] text-text-muted">{item.owner ?? item.agent}</span>
    </>
  );
  const className = 'flex items-start gap-3 border-t border-border-muted px-6 py-3';

  if (!item.link) return <div className={className}>{body}</div>;

  return item.link.startsWith('/platform/') ? (
    <Link href={item.link} className={`${className} transition-colors hover:bg-surface-secondary/50`}>
      {body}
    </Link>
  ) : (
    <a
      href={item.link}
      target="_blank"
      rel="noopener noreferrer"
      className={`${className} transition-colors hover:bg-surface-secondary/50`}
    >
      {body}
    </a>
  );
};

/**
 * "From your agents" on the Home screen: what the agent team needs from
 * Kevin, the drafts waiting for a person, and what they handled
 *
 * Shows each agent's own time. A report older than 36 hours is never shown as
 * current: its items are hidden and the agent reads "Not updated since …".
 * Staff only; partner logins are refused by the server and see nothing.
 */
const FromYourAgentsCard = () => {
  const api = useTRPC();
  const [showHandled, setShowHandled] = useState(false);
  const { data: agents } = useQuery({
    ...api.agentTeam.getReports.queryOptions(),
    retry: false,
    refetchInterval: 5 * 60 * 1000,
  });

  if (!agents) return null;

  const current = agents.filter((a) => a.report && !a.report.stale);
  const collect = (pick: 'needsYou' | 'drafts' | 'handled') =>
    current.flatMap((a) => (a.report?.[pick] ?? []).map((item) => ({ ...item, agent: a.label })));
  const needsYou = collect('needsYou');
  const drafts = collect('drafts');
  const handled = collect('handled');

  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex items-center justify-between px-6 py-4">
          <p className="text-[15px] font-bold">From your agents</p>
        </div>

        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border-muted px-6 py-3 text-[12px]">
          {agents.map((a) => (
            <span key={a.agentId} className="flex items-center gap-1.5">
              <span className="font-semibold">{a.label}</span>
              {!a.report && <span className="text-text-muted">No report yet</span>}
              {a.report && a.report.stale && (
                <span className="text-text-warning">
                  Not updated since {format(new Date(a.report.reportedAt), 'd MMM, HH:mm')}
                </span>
              )}
              {a.report && !a.report.stale && (
                <span className="text-text-muted">
                  {format(new Date(a.report.reportedAt), 'HH:mm')}
                  {a.report.shadow ? ' · trial week' : ''}
                </span>
              )}
            </span>
          ))}
        </div>

        <p className="border-t border-border-muted px-6 pt-3 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
          Needs you ({needsYou.length})
        </p>
        {needsYou.length === 0 ? (
          <p className="px-6 pb-3 pt-1 text-[13px] text-text-muted">Nothing waiting on you.</p>
        ) : (
          <div className="mt-2 flex flex-col">
            {needsYou.map((item, i) => (
              <ItemRow key={`n${i}`} item={item} />
            ))}
          </div>
        )}

        {drafts.length > 0 && (
          <>
            <p className="border-t border-border-muted px-6 pt-3 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              Drafts waiting ({drafts.length})
            </p>
            <div className="mt-2 flex flex-col">
              {drafts.map((item, i) => (
                <ItemRow key={`d${i}`} item={item} />
              ))}
            </div>
          </>
        )}

        {handled.length > 0 && (
          <div className="border-t border-border-muted">
            <button
              type="button"
              onClick={() => setShowHandled((v) => !v)}
              className="w-full px-6 py-3 text-left text-[12px] text-text-muted hover:text-text-primary"
            >
              Handled for you ({handled.length}) {showHandled ? '▴' : '▾'}
            </button>
            {showHandled && (
              <div className="flex flex-col">
                {handled.map((item, i) => (
                  <ItemRow key={`h${i}`} item={item} />
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default FromYourAgentsCard;
