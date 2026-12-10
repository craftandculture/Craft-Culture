'use client';

import DueMenu from './DueMenu';
import GiveToMenu from './GiveToMenu';
import TaskRow from './TaskRow';
import TickBox from './TickBox';
import type { Board, BoardPart, BoardTask } from '../types/Board';
import type { CardActions } from '../types/CardActions';
import holdState from '../utils/holdState';
import partLabel from '../utils/partLabel';
import type { PartState } from '../utils/partState';
import shortDate from '../utils/shortDate';

interface JobPartsRowProps {
  task: BoardTask;
  rows: { part: BoardPart; state: PartState }[];
  board: Board;
  actions: CardActions;
  showMeta?: boolean;
}

/**
 * One job on a person's list, once, with their parts listed inside it
 *
 * A job with one part for this person is the plain row. With several, the
 * title shows once and each part is its own line to tick and date.
 */
const JobPartsRow = ({ task, rows, board, actions, showMeta }: JobPartsRowProps) => {
  const only = rows.length === 1 ? rows[0] : undefined;
  if (only) {
    return <TaskRow task={task} part={only.part} state={only.state} board={board} actions={actions} showMeta={showMeta} />;
  }

  const hold = holdState(task, actions.today);
  const onHold = hold !== 'none';
  const done = task.parts.filter((p) => p.done).length;
  const area = board.areas.find((a) => a.id === task.areaId)?.name;
  const meta = [
    showMeta && area,
    `${rows.length} parts for you`,
    task.parts.length > rows.length && `${done} of ${task.parts.length} done across the team`,
    task.linkLabel,
    task.repeat && `Repeats ${task.repeat}`,
  ].filter(Boolean);

  return (
    <div className={`px-4 py-3 ${hold === 'hold' ? 'opacity-60' : ''}`}>
      <button type="button" onClick={() => actions.onOpen(task.id)} className="w-full text-left">
        <p className="line-clamp-2 text-[14px] font-semibold leading-snug tracking-tight text-text-primary">
          {task.urgent && !onHold && (
            <span className="mr-1.5 inline-block size-2 -translate-y-px rounded-full bg-red-500 align-middle" title="Urgent" />
          )}
          {task.title}
        </p>
        {hold === 'hold' && (
          <p className="mt-0.5 text-xs text-text-muted">
            Waiting on: {task.waitingOn}
            {task.waitingUntil && ` · follow up ${shortDate(task.waitingUntil)}`}
          </p>
        )}
        {hold === 'followUp' && (
          <p className="mt-0.5 text-xs font-medium text-text-danger">
            Follow up with {task.waitingOn}
            {task.waitingUntil && ` (due ${shortDate(task.waitingUntil)})`}
          </p>
        )}
        <p className="mt-0.5 text-[11px] text-text-muted">{meta.join(' · ')}</p>
      </button>
      <ul className="mt-2 space-y-1.5">
        {rows.map(({ part, state }) => (
          <li key={part.id} className="flex items-start gap-2.5">
            <TickBox
              label={`Mark "${part.what}" done`}
              checked={false}
              disabled={state === 'blocked' || onHold || actions.busy}
              onChange={() => actions.onTick(part.id, true)}
            />
            <p className={`min-w-0 flex-1 text-sm ${state === 'blocked' ? 'text-text-muted' : 'text-text-secondary'}`}>
              {partLabel(task.title, part.what) ?? part.what}
            </p>
            {!onHold && state !== 'blocked' && (
              <DueMenu partId={part.id} due={part.due} state={state} today={actions.today} urgent={task.urgent} />
            )}
            {!onHold && <GiveToMenu partId={part.id} ownerId={part.ownerId} board={board} />}
          </li>
        ))}
      </ul>
    </div>
  );
};

export default JobPartsRow;
