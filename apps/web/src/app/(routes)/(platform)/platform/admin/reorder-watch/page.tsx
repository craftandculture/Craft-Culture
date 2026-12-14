import { redirect } from 'next/navigation';

import AdminPageHeader from '@/app/_admin/components/AdminPageHeader';
import getUserOrRedirect from '@/app/_auth/data/getUserOrRedirect';
import getOnOrderByWine from '@/app/_buying/data/getOnOrderByWine';
import wineKeyOf from '@/app/_buying/utils/wineKeyOf';
import getOutletReorderList from '@/app/_distribution/data/getOutletReorderList';
import type { ReorderLine } from '@/app/_distribution/data/getOutletReorderList';
import canSendReorderLine from '@/app/_distribution/utils/canSendReorderLine';
import isStaff from '@/app/_distribution/utils/isStaff';
import Typography from '@/app/_ui/components/Typography/Typography';
import { client } from '@/database/client';

export const dynamic = 'force-dynamic';

const canSend = canSendReorderLine;

const shortDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' });

const supplyOf = (line: ReorderLine) => {
  const s = line.supply;
  const parts: string[] = [];
  if (s?.stock) parts.push(`${s.stock} at C&C`);
  if (s?.consignor) parts.push(`${s.consignor} ${s.consignorName ?? 'consignor'} at C&C`);
  if (s?.inbound) parts.push(`${s.inbound} inbound${s.inboundEta ? ` ${shortDate(s.inboundEta)}` : ''}`);
  if (parts.length) return parts.join(' · ');
  if (line.alternatives.length) {
    return `Other vintage — confirm with the distributor: ${line.alternatives
      .map((a) => `${a.vintage} (${a.stock ? `${a.stock} btl` : 'inbound'})`)
      .join(', ')}`;
  }
  return '—';
};

const STATUS = {
  oos: { label: 'Out', tone: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300' },
  low: { label: 'Low', tone: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300' },
  oneoff: { label: 'One-off', tone: 'bg-fill-muted text-text-muted' },
} as const;

/** One table of reorder lines */
type OnOrder = Awaited<ReturnType<typeof getOnOrderByWine>>;

/** Bought on a purchase and not landed yet (Buying) */
const onOrderOf = (line: ReorderLine, onOrder: OnOrder) => {
  const rows = onOrder.get(wineKeyOf(line.lwin18) ?? '') ?? [];
  if (!rows.length) return null;
  return rows
    .map((r) => `${r.bottles} on order ${r.number}${r.expectedAt ? ` ETA ${shortDate(r.expectedAt)}` : ''} (${r.forWhom})`)
    .join(' · ');
};

const Lines = ({ lines, showSupply, onOrder }: { lines: ReorderLine[]; showSupply: boolean; onOrder: OnOrder }) => (
  <div className="overflow-x-auto rounded-xl border border-border-muted">
    <table className="w-full text-sm">
      <thead className="border-b border-border-muted text-left text-xs uppercase tracking-wide text-text-muted">
        <tr>
          <th className="px-3 py-2">Wine</th>
          <th className="px-3 py-2">Owner</th>
          <th className="px-3 py-2 text-right">Sold 30d / 90d</th>
          <th className="px-3 py-2 text-right">On shelf</th>
          {showSupply && <th className="px-3 py-2 text-right">Send</th>}
          {showSupply && <th className="px-3 py-2">From</th>}
        </tr>
      </thead>
      <tbody className="divide-y divide-border-muted">
        {lines.map((line) => (
          <tr key={`${line.lwin18}-${line.owner}`}>
            <td className="px-3 py-2">
              <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-medium ${STATUS[line.status].tone}`}>
                {STATUS[line.status].label}
              </span>
              <span className="font-medium">{line.wine}</span>
              {onOrderOf(line, onOrder) && (
                <span className="mt-0.5 block text-[11px] font-medium text-sky-700 dark:text-sky-300">{onOrderOf(line, onOrder)}</span>
              )}
            </td>
            <td className="whitespace-nowrap px-3 py-2 text-text-muted">{line.owner}</td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
              {line.sold30} / {line.sold90}
            </td>
            <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
              {line.held}
              {line.status === 'low' && line.daysCover !== null && (
                <span className="text-text-muted"> (~{line.daysCover}d)</span>
              )}
              {line.inTransit > 0 && <span className="text-text-muted"> +{line.inTransit} coming</span>}
            </td>
            {showSupply && (
              <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">
                {line.unit === 'case'
                  ? `${line.suggestCases} cs of ${line.pack}`
                  : `${line.suggestBottles} btl`}
                {line.available > 0 && line.available < line.suggestBottles && (
                  <span className="mt-0.5 block text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    only {line.available} of {line.suggestBottles}
                  </span>
                )}
              </td>
            )}
            {showSupply && <td className="px-3 py-2 text-text-muted">{supplyOf(line)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

/**
 * Reorder watch — the full list behind the daily #cd-stock-levels post
 *
 * The post names the first wines to source and says how many more there are;
 * this page has every one. Same data and rules as the post, read live from
 * the distributor's latest stock count. C&C staff only: it shows every
 * consignor's position.
 */
const ReorderWatchPage = async () => {
  const user = await getUserOrRedirect();
  if (!isStaff(user)) redirect('/platform');

  const outlets = await client<{ id: string; name: string }[]>`
    SELECT id, name FROM cons_outlets WHERE is_active AND connector = 'api' ORDER BY name
  `;
  const lists = await Promise.all(
    outlets.map(async (outlet) => ({ outlet, ...(await getOutletReorderList(outlet.id)) })),
  );
  const onOrder = await getOnOrderByWine().catch(() => new Map() as OnOrder);

  return (
    <main className="container space-y-8 py-8">
      <AdminPageHeader
        title="Reorder watch"
        description="Wines the distributor is out of (sold in the last 30 days) or has under 14 days of stock for, from their latest count. To send: we, or the consignor, hold it or have it inbound. To source: nobody holds it, then one-offs that sold this quarter but not this month. C&C staff only."
      />

      {lists.map(({ outlet, takenAt, lines }) => {
        const toSend = lines.filter(canSend);
        const toSource = lines.filter((l) => !canSend(l));
        return (
          <section key={outlet.id} className="space-y-5">
            <Typography variant="headingSm" asChild>
              <h2>
                {outlet.name}
                <span className="ml-2 text-sm font-normal text-text-muted">
                  stock as of{' '}
                  {takenAt
                    ? new Date(takenAt).toLocaleString('en-GB', {
                        day: 'numeric',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                        timeZone: 'Asia/Dubai',
                      })
                    : 'unknown'}{' '}
                  · {toSend.length} to send · {toSource.length} to source
                </span>
              </h2>
            </Typography>

            {/* A plain GET form: picks become the export's query, no script needed */}
            <form
              action="/api/admin/reorder-watch/export"
              method="get"
              className="flex flex-wrap items-end gap-3 rounded-xl border border-border-muted bg-fill-primary p-3"
            >
              <label className="flex flex-col gap-1 text-xs text-text-muted">
                Section
                <select name="section" defaultValue="all" className="rounded-md border border-border-muted bg-background-primary px-2 py-1.5 text-sm text-text-primary">
                  <option value="all">To send and To source</option>
                  <option value="send">To send</option>
                  <option value="source">To source</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-xs text-text-muted">
                Owner
                <select name="owner" defaultValue="all" className="rounded-md border border-border-muted bg-background-primary px-2 py-1.5 text-sm text-text-primary">
                  <option value="all">All owners</option>
                  {[...new Set(lines.map((l) => l.owner))].sort().map((owner) => (
                    <option key={owner} value={owner}>
                      {owner}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className="rounded-md bg-text-primary px-3 py-1.5 text-sm font-medium text-background-primary hover:opacity-90"
              >
                Export to Excel
              </button>
              <span className="text-xs text-text-muted">One sheet per owner.</span>
            </form>

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">To send</h3>
              {toSend.length ? <Lines lines={toSend} showSupply onOrder={onOrder} /> : <p className="text-sm text-text-muted">Nothing.</p>}
            </div>
            <div className="space-y-2">
              <h3 className="text-sm font-semibold">To source</h3>
              {toSource.length ? <Lines lines={toSource} showSupply={false} onOrder={onOrder} /> : <p className="text-sm text-text-muted">Nothing.</p>}
            </div>
          </section>
        );
      })}
    </main>
  );
};

export default ReorderWatchPage;
