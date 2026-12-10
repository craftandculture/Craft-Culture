/**
 * Whether a job is on hold, or its follow-up date has come
 *
 * A job waiting on someone is on hold until its follow-up date, and never
 * overdue meanwhile. From that date it needs chasing, and counts as overdue
 * until the go-ahead is recorded or a new date is set. A waiting job with no
 * date (made before the date was asked for) stays on hold.
 *
 * @example
 *   holdState(task, '2026-12-10'); // 'none' | 'hold' | 'followUp'
 *
 * @param task - The job
 * @param today - Today in Dubai, YYYY-MM-DD
 */
const holdState = (task: { waitingOn: string | null; waitingUntil?: string | null }, today: string) => {
  if (!task.waitingOn) return 'none' as const;
  if (task.waitingUntil && task.waitingUntil <= today) return 'followUp' as const;
  return 'hold' as const;
};

export default holdState;
