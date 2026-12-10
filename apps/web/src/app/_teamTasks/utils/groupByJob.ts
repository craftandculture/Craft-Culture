import type { PartState } from './partState';
import type { BoardPart, BoardTask } from '../types/Board';

interface PartRow {
  task: BoardTask;
  part: BoardPart;
  state: PartState;
}

/**
 * One entry per job, with that person's parts inside it
 *
 * "Month-end partner settlement" showed three times in Laraine's column, once
 * per part (10 Dec 2026). The rows arrive most pressing first, so each job
 * takes the place of its most pressing part and keeps its parts in order.
 *
 * @example
 *   groupByJob(rows); // [{ task, rows: [three parts] }, …]
 *
 * @param rows - One person's open parts, already sorted
 */
const groupByJob = <R extends PartRow>(rows: R[]) => {
  const groups = new Map<string, { task: BoardTask; rows: R[] }>();

  for (const row of rows) {
    const group = groups.get(row.task.id) ?? { task: row.task, rows: [] };
    group.rows.push(row);
    groups.set(row.task.id, group);
  }

  return [...groups.values()];
};

export default groupByJob;
