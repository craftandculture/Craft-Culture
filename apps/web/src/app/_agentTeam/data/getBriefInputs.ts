import { and, desc, eq, ilike, inArray } from 'drizzle-orm';

import getOutletReorderList from '@/app/_distribution/data/getOutletReorderList';
import getPaymentsBoard from '@/app/_payments/data/getPaymentsBoard';
import type { PaymentGroup } from '@/app/_payments/types/Board';
import db, { client } from '@/database/client';
import { logisticsQuoteRequests, teamTasks } from '@/database/schema';

/** How many low-stock lines per outlet the brief carries; the page has the rest */
const REORDER_LINES = 15;

/** Payments received within this many days count as "paid since" */
const PAID_DAYS = 7;

const shiftDay = (isoDay: string, days: number) => {
  const date = new Date(`${isoDay}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

/** A payments-board row as an agent needs it: who, how much, how late, what was said last */
const slimGroup = (group: PaymentGroup) => ({
  name: group.name,
  label: group.label,
  currency: group.currency,
  amount: group.amount,
  section: group.section,
  status: group.status,
  dueOn: group.dueOn,
  overdueDays: group.overdueDays,
  nextChaseOn: group.nextChaseOn,
  waitingOn: group.waitingOn,
  documents: group.lines.map((line) => ({ number: line.number, dueOn: line.dueOn, amount: line.amount })),
  lastNote: group.notes[0] ? { body: group.notes[0].body, by: group.notes[0].byName, at: group.notes[0].at } : null,
});

/**
 * Everything the Chief of staff and Finance agents read from the Index, in one
 * call
 *
 * Only what already exists, read the same way its own screen reads it: the
 * Payments board, each API outlet's low-stock list (the cd-reorder report),
 * Team Tasks waiting on Kevin, and open freight quote requests. Each part is
 * read on its own, so one failing part is reported as unavailable rather than
 * failing the whole brief.
 *
 * @example
 *   const inputs = await getBriefInputs();
 *
 * @returns The brief inputs, with when each was read
 */
const getBriefInputs = async () => {
  const settle = async <T>(read: () => Promise<T>) => {
    try {
      return { ok: true as const, value: await read() };
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  };

  const [payments, reorder, tasks, freight] = await Promise.all([
    settle(async () => {
      const board = await getPaymentsBoard();
      const since = shiftDay(board.today, -PAID_DAYS);
      const moneyIn = board.groups.filter((g) => g.side === 'in');

      return {
        today: board.today,
        invoicesSyncedAt: board.invoicesSyncedAt,
        followUpsReadable: board.ready,
        overdue: board.tiles.overdue,
        needsAction: moneyIn.filter((g) => g.section === 'action').map(slimGroup),
        chasing: moneyIn.filter((g) => g.section === 'chasing').map(slimGroup),
        onHold: moneyIn.filter((g) => g.section === 'hold').map(slimGroup),
        billsWaitingOnKevin: board.groups
          .filter((g) => g.side === 'out' && g.status === 'waiting_kevin')
          .map(slimGroup),
        paidSince: board.recentPayments.filter((p) => p.direction === 'received' && p.paidOn >= since),
      };
    }),
    settle(async () => {
      const outlets = await client<{ id: string; name: string }[]>`
        SELECT id, name FROM cons_outlets
        WHERE is_active AND connector = 'api'
        ORDER BY name
      `;

      return Promise.all(
        outlets.map(async (outlet) => {
          const { takenAt, lines } = await getOutletReorderList(outlet.id);

          return {
            outlet: outlet.name,
            takenAt: takenAt ? new Date(takenAt).toISOString() : null,
            outOfStock: lines.filter((l) => l.status === 'oos').length,
            low: lines.filter((l) => l.status === 'low').length,
            lines: lines.slice(0, REORDER_LINES).map((l) => ({
              wine: l.wine,
              owner: l.owner,
              status: l.status,
              daysCover: l.daysCover,
              sold30: l.sold30,
              suggest: l.unit === 'case' ? `${l.suggestCases} cs` : `${l.suggestBottles} btl`,
              weHold: l.available,
            })),
            more: Math.max(0, lines.length - REORDER_LINES),
          };
        }),
      );
    }),
    settle(() =>
      db
        .select({
          id: teamTasks.id,
          title: teamTasks.title,
          waitingOn: teamTasks.waitingOn,
          waitingUntil: teamTasks.waitingUntil,
          urgent: teamTasks.urgent,
        })
        .from(teamTasks)
        .where(and(eq(teamTasks.status, 'open'), ilike(teamTasks.waitingOn, '%kevin%')))
        .orderBy(desc(teamTasks.urgent), teamTasks.waitingUntil),
    ),
    settle(() =>
      db
        .select({
          number: logisticsQuoteRequests.requestNumber,
          status: logisticsQuoteRequests.status,
          priority: logisticsQuoteRequests.priority,
          from: logisticsQuoteRequests.originCountry,
          to: logisticsQuoteRequests.destinationCountry,
          requestedAt: logisticsQuoteRequests.requestedAt,
        })
        .from(logisticsQuoteRequests)
        .where(inArray(logisticsQuoteRequests.status, ['pending', 'in_progress', 'quoted']))
        .orderBy(logisticsQuoteRequests.requestedAt),
    ),
  ]);

  return {
    readAt: new Date().toISOString(),
    payments,
    reorder,
    tasksWaitingOnKevin: tasks,
    openFreightRequests: freight,
  };
};

export default getBriefInputs;
