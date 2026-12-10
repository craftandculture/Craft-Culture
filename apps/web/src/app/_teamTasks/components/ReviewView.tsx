'use client';

import DueMenu from './DueMenu';
import TwoStepButton from './TwoStepButton';
import type { Board, BoardTask } from '../types/Board';
import type { CardActions } from '../types/CardActions';
import holdState from '../utils/holdState';
import partLabel from '../utils/partLabel';
import partState from '../utils/partState';
import shortDate from '../utils/shortDate';

const th = 'px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-text-muted';
const td = 'px-3 py-2 text-sm text-text-primary';

/**
 * Weekly review: the Monday meeting on one page, and printable
 *
 * The three lists to clear each week, each fixable in place: work past its
 * date (move it), finished jobs still open (close them), and work with no
 * date (give it one). Then each person's load and what closed in the last
 * seven days. Replaces the weekly PDF.
 */
const ReviewView = ({
  board,
  tasks,
  today,
  actions,
}: {
  board: Board;
  tasks: BoardTask[];
  today: string;
  actions: CardActions;
}) => {
  const weekAgo = Date.now() - 7 * 864e5;
  const name = (id: string | null) => board.team.find((m) => m.id === id)?.name ?? '';
  const open = tasks.filter((t) => t.status === 'open');
  const closed = tasks
    .filter((t) => t.status === 'closed' && new Date(t.closedAt ?? 0).getTime() >= weekAgo)
    .sort((a, b) => new Date(b.closedAt ?? 0).getTime() - new Date(a.closedAt ?? 0).getTime());
  const active = open.filter((t) => holdState(t, today) === 'none');
  const overdue = active
    .flatMap((t) => t.parts.filter((p) => partState(p, t, today) === 'overdue').map((p) => ({ t, p })))
    .sort((a, b) => (a.p.due ?? '').localeCompare(b.p.due ?? ''));
  const followUps = open
    .filter((t) => holdState(t, today) === 'followUp')
    .sort((a, b) => (a.waitingUntil ?? '').localeCompare(b.waitingUntil ?? ''));
  const finished = open.filter((t) => t.parts.length > 0 && t.parts.every((p) => p.done));
  const undatedParts = active
    .flatMap((t) => t.parts.filter((p) => !p.done && !p.due && partState(p, t, today) !== 'blocked').map((p) => ({ t, p })))
    .sort((a, b) => Number(b.t.urgent) - Number(a.t.urgent));

  const load = board.team
    .map((m) => {
      const rows = open.flatMap((t) => t.parts.filter((p) => p.ownerId === m.id && !p.done).map((p) => ({ t, s: partState(p, t, today) })));
      const active = rows.filter((r) => holdState(r.t, today) !== 'hold');
      return {
        m,
        open: active.length,
        overdue: active.filter((r) => r.s === 'overdue' || holdState(r.t, today) === 'followUp').length,
        week: active.filter((r) => r.s === 'today' || r.s === 'week').length,
        urgent: active.filter((r) => r.t.urgent).length,
        hold: rows.length - active.length,
        closed: closed.filter((t) => t.parts.some((p) => p.ownerId === m.id)).length,
      };
    })
    .filter((r) => r.open || r.hold || r.closed);

  return (
    <div className="space-y-6">
      <style>{'@media print { header, nav, .tt-controls { display: none !important; } }'}</style>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid flex-1 grid-cols-2 gap-2 sm:grid-cols-5">
          {[
            { label: 'Closed this week', value: closed.length, tone: 'text-text-success' },
            { label: 'Past their date', value: overdue.length + followUps.length, tone: overdue.length + followUps.length ? 'text-text-danger' : '' },
            { label: 'Finished, not closed', value: finished.length, tone: finished.length ? 'text-text-success' : '' },
            { label: 'No date', value: undatedParts.length, tone: undatedParts.length ? 'text-text-warning' : '' },
            { label: 'Open jobs', value: open.length, tone: '' },
          ].map((k) => (
            <div key={k.label} className="rounded-xl border border-border-muted bg-surface-primary shadow-sm px-4 py-3">
              <p className={`text-2xl font-bold tabular-nums ${k.tone}`}>{k.value}</p>
              <p className="text-xs text-text-muted">{k.label}</p>
            </div>
          ))}
        </div>
        <button
          type="button"
          onClick={() => window.print()}
          className="tt-controls h-8 rounded-lg border border-border-primary bg-fill-primary px-3 text-sm font-medium text-text-primary"
        >
          Print
        </button>
      </div>

      <section>
        <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-muted">Each person</h2>
        <div className="overflow-x-auto rounded-xl border border-border-muted bg-surface-primary shadow-sm">
          <table className="w-full">
            <thead className="border-b border-border-muted">
              <tr>
                <th className={th}>Person</th>
                <th className={`${th} text-right`}>Closed this week</th>
                <th className={`${th} text-right`}>Open</th>
                <th className={`${th} text-right`}>Overdue</th>
                <th className={`${th} text-right`}>Due this week</th>
                <th className={`${th} text-right`}>Urgent</th>
                <th className={`${th} text-right`}>On hold</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-muted">
              {load.map((r) => (
                <tr key={r.m.id}>
                  <td className={`${td} font-medium`}>{r.m.name}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.closed}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.open}</td>
                  <td className={`${td} text-right tabular-nums ${r.overdue ? 'font-semibold text-text-danger' : ''}`}>{r.overdue}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.week}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.urgent}</td>
                  <td className={`${td} text-right tabular-nums text-text-muted`}>{r.hold}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section>
        <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-danger">
          Past their date · {overdue.length + followUps.length}
        </h2>
        {overdue.length + followUps.length ? (
          <div className="divide-y divide-border-muted rounded-xl border border-border-muted bg-surface-primary shadow-sm">
            {followUps.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-28 shrink-0 text-text-danger">{shortDate(t.waitingUntil!)}</span>
                <button type="button" onClick={() => actions.onOpen(t.id)} className="min-w-0 flex-1 text-left text-text-primary">
                  {t.title}
                  <span className="text-text-muted"> · follow up with {t.waitingOn}</span>
                </button>
                <span className="shrink-0 text-text-muted">
                  {[...new Set(t.parts.filter((p) => !p.done).map((p) => name(p.ownerId)))].join(', ')}
                </span>
              </div>
            ))}
            {overdue.map(({ t, p }) => (
              <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-28 shrink-0 text-text-danger">{shortDate(p.due!)}</span>
                <button type="button" onClick={() => actions.onOpen(t.id)} className="min-w-0 flex-1 text-left text-text-primary">
                  {t.title}
                  {partLabel(t.title, p.what) && <span className="text-text-muted"> · {partLabel(t.title, p.what)}</span>}
                </button>
                <span className="shrink-0 text-text-muted">{name(p.ownerId)}</span>
                <span className="tt-controls">
                  <DueMenu partId={p.id} due={p.due} state="overdue" today={today} urgent={t.urgent} />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-text-muted">Nothing past its date.</p>
        )}
      </section>

      <section>
        <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-success">
          Finished, not closed · {finished.length}
        </h2>
        {finished.length ? (
          <div className="divide-y divide-border-muted rounded-xl border border-border-muted bg-surface-primary shadow-sm">
            {finished.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <button type="button" onClick={() => actions.onOpen(t.id)} className="min-w-0 flex-1 text-left text-text-primary">
                  {t.title}
                  <span className="text-text-muted"> · every part done</span>
                </button>
                <span className="tt-controls">
                  <TwoStepButton label="Close" confirmLabel="Yes, close" size="xs" onConfirm={() => actions.onClose(t.id)} />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-text-muted">Every finished job is closed.</p>
        )}
      </section>

      {undatedParts.length > 0 && (
        <section>
          <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-warning">
            No date · {undatedParts.length}
          </h2>
          <p className="mb-1.5 text-xs text-text-muted">These cannot go overdue or be chased until they have a date. Set one here; urgent ones first.</p>
          <div className="divide-y divide-border-muted rounded-xl border border-border-muted bg-surface-primary shadow-sm">
            {undatedParts.map(({ t, p }) => (
              <div key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="min-w-0 flex-1 text-text-primary">
                  {t.urgent && <span className="mr-1.5 inline-block size-2 rounded-full bg-red-500 align-middle" title="Urgent" />}
                  {t.title}
                  {partLabel(t.title, p.what) && <span className="text-text-muted"> · {partLabel(t.title, p.what)}</span>}
                </span>
                <span className="w-32 shrink-0 text-right text-text-muted">{name(p.ownerId)}</span>
                <span className="tt-controls">
                  <DueMenu partId={p.id} due={p.due} state="undated" today={today} urgent={t.urgent} />
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-text-success">Closed this week · {closed.length}</h2>
        {closed.length ? (
          <div className="divide-y divide-border-muted rounded-xl border border-border-muted bg-surface-primary shadow-sm">
            {closed.map((t) => (
              <div key={t.id} className="flex items-center gap-3 px-3 py-2 text-sm">
                <span className="w-28 shrink-0 text-text-muted">
                  {new Date(t.closedAt!).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' })}
                </span>
                <span className="min-w-0 flex-1 text-text-primary">{t.title}</span>
                <span className="shrink-0 text-text-muted">{name(t.closedBy)}</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-sm text-text-muted">Nothing closed in the last seven days.</p>
        )}
      </section>
    </div>
  );
};

export default ReviewView;
