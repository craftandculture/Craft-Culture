'use client';

import {
  IconArrowBackUp,
  IconArrowRight,
  IconCalendarEvent,
  IconFileUpload,
  IconPencil,
  IconPlus,
  IconShieldCheck,
} from '@tabler/icons-react';
import { useState } from 'react';

import { card, dayLabel, sectionHeading } from './exportUi';
import { EXPORT_STAGES } from '../../utils/exportStages';

export interface ExportHistoryEntry {
  id: string;
  notes: string | null;
  action: string;
  createdAt: Date | string;
  userName: string | null;
}

interface ExportJobHistoryProps {
  history: ExportHistoryEntry[];
  /** Today in Dubai, YYYY-MM-DD */
  today: string;
}

/** Entries shown before "Show all" */
const FIRST_SHOWN = 6;

const stageIndexOf = (label: string) => EXPORT_STAGES.findIndex((s) => s.label === label.trim());

const dubaiDay = (at: Date) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dubai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);

const dubaiTime = (at: Date) =>
  at.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dubai', hour: '2-digit', minute: '2-digit' });

const firstName = (name: string | null) => (name ? name.trim().split(/\s+/)[0] : null);

/**
 * Read one log entry as a line a person would write
 *
 * Stage moves read "Moved to Shipped", and a move to an earlier stage is
 * called out as a move back, so a corrected mistake is easy to tell apart.
 */
const describe = (entry: ExportHistoryEntry) => {
  const text = entry.notes ?? entry.action;
  const move = entry.action === 'status_changed' ? text.split(' → ') : null;
  if (move?.length === 2) {
    const [from, to] = move as [string, string];
    const back = stageIndexOf(to) >= 0 && stageIndexOf(to) < stageIndexOf(from);
    return {
      Icon: back ? IconArrowBackUp : IconArrowRight,
      tone: back ? 'text-amber-600 bg-amber-50 dark:bg-amber-500/10' : 'text-text-primary bg-surface-muted',
      title: back ? `Moved back to ${to}` : `Moved to ${to}`,
      detail: `from ${from}`,
    };
  }
  if (entry.action === 'document_uploaded' || /uploaded/i.test(text)) {
    return { Icon: IconFileUpload, tone: 'text-text-primary bg-surface-muted', title: text.replace(/^(\w+) uploaded:\s*/i, '$1 uploaded · '), detail: null };
  }
  if (entry.action === 'created' || /opened/i.test(text)) {
    return { Icon: IconPlus, tone: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-500/10', title: text, detail: null };
  }
  if (/ dated | date cleared/.test(text)) {
    return { Icon: IconCalendarEvent, tone: 'text-text-primary bg-surface-muted', title: text, detail: null };
  }
  if (entry.action === 'bond_updated') {
    return { Icon: IconShieldCheck, tone: 'text-text-primary bg-surface-muted', title: text, detail: null };
  }
  return { Icon: IconPencil, tone: 'text-text-muted bg-surface-muted', title: text, detail: null };
};

/**
 * An export job's history as a timeline, newest first, grouped by day
 *
 * Each line says what happened, who did it and at what time (Dubai). Only the
 * latest few show until "Show all" is pressed.
 */
const ExportJobHistory = ({ history, today }: ExportJobHistoryProps) => {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? history : history.slice(0, FIRST_SHOWN);

  const days: { day: string; entries: ExportHistoryEntry[] }[] = [];
  for (const entry of shown) {
    const day = dubaiDay(new Date(entry.createdAt));
    const last = days[days.length - 1];
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }

  const yesterday = dubaiDay(new Date(new Date(`${today}T12:00:00+04:00`).getTime() - 86_400_000));
  const dayHeading = (day: string) => (day === today ? 'Today' : day === yesterday ? 'Yesterday' : dayLabel(day));

  return (
    <section className={`${card} p-5`}>
      <div className="mb-3 flex items-center justify-between">
        <p className={sectionHeading}>History</p>
        {history.length > 0 ? <span className="text-xs text-text-muted">{history.length} events</span> : null}
      </div>

      {history.length === 0 ? (
        <p className="py-4 text-center text-sm text-text-muted">Nothing recorded yet.</p>
      ) : (
        <div className="space-y-4">
          {days.map(({ day, entries }) => (
            <div key={day}>
              <p className="mb-2 text-xs font-medium text-text-muted">{dayHeading(day)}</p>
              <ol className="relative space-y-3 before:absolute before:top-2 before:bottom-2 before:left-[13px] before:w-px before:bg-border-muted">
                {entries.map((entry) => {
                  const { Icon, tone, title, detail } = describe(entry);
                  const who = firstName(entry.userName);
                  return (
                    <li key={entry.id} className="relative flex gap-3">
                      <span className={`relative z-10 flex size-7 shrink-0 items-center justify-center rounded-full ring-4 ring-surface-primary ${tone}`}>
                        <Icon size={14} />
                      </span>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <p className="text-sm text-text-primary">
                          {title}
                          {detail ? <span className="text-text-muted"> {detail}</span> : null}
                        </p>
                        <p className="text-xs text-text-muted">
                          {who ? `${who} · ` : ''}
                          {dubaiTime(new Date(entry.createdAt))}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
        </div>
      )}

      {history.length > FIRST_SHOWN ? (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-4 w-full rounded-lg py-1.5 text-xs font-medium text-text-muted hover:bg-surface-secondary hover:text-text-primary"
        >
          {showAll ? 'Show fewer' : `Show all ${history.length}`}
        </button>
      ) : null}
    </section>
  );
};

export default ExportJobHistory;
