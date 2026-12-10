'use client';

import DueMenu from './DueMenu';
import GiveToMenu from './GiveToMenu';
import TickBox from './TickBox';
import type { Board, BoardPart, BoardTask } from '../types/Board';
import type { CardActions } from '../types/CardActions';
import holdState from '../utils/holdState';
import partLabel from '../utils/partLabel';
import type { PartState } from '../utils/partState';
import shortDate from '../utils/shortDate';

interface TaskRowProps {
  task: BoardTask;
  part: BoardPart;
  state: PartState;
  board: Board;
  actions: CardActions;
  /** Wide lists (My tasks): show the area and who else is on the job, with the date on the right.
   * Narrow columns (By person) put the date and hand-over under the text instead. */
  showMeta?: boolean;
}

/**
 * One person's part as a single list row: tick, title, what to do, due date
 *
 * Used by My tasks and By person. Jobs on hold and parts waiting for an
 * earlier part cannot be ticked and say why.
 */
const TaskRow = ({ task, part, state, board, actions, showMeta }: TaskRowProps) => {
  const label = partLabel(task.title, part.what);
  const hold = holdState(task, actions.today);
  const onHold = hold !== 'none';
  const first = part.waitsForPartId ? task.parts.find((p) => p.id === part.waitsForPartId) : undefined;
  const firstOwner = first ? board.team.find((m) => m.id === first.ownerId)?.name : undefined;
  const others = [...new Set(task.parts.filter((p) => p.ownerId !== part.ownerId).map((p) => p.ownerId))]
    .map((id) => board.team.find((m) => m.id === id)?.name.split(' ')[0])
    .filter(Boolean);
  const area = board.areas.find((a) => a.id === task.areaId)?.name;
  const done = task.parts.filter((p) => p.done).length;

  const meta = [
    showMeta && area,
    showMeta && others.length > 0 && `with ${others.join(', ')}`,
    showMeta && task.parts.length > 1 && `${done} of ${task.parts.length} parts done`,
    task.linkLabel,
    task.partnerId && `Shared with ${board.partners.find((p) => p.id === task.partnerId)?.name ?? 'a partner'}`,
    task.forTag === 'client' ? 'Client' : task.forTag === 'distributor' ? 'Distributor' : null,
    task.repeat && `Repeats ${task.repeat}`,
  ].filter(Boolean);

  return (
    <div className={`group relative flex items-start gap-3 px-4 py-3 transition-colors hover:bg-surface-secondary/50 ${hold === 'hold' ? 'opacity-60' : ''}`}>
      <TickBox
        label={`Mark "${task.title}" done`}
        checked={false}
        disabled={state === 'blocked' || onHold || actions.busy}
        onChange={() => actions.onTick(part.id, true)}
      />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => actions.onOpen(task.id)} className="w-full text-left">
          <p className="line-clamp-2 text-[14px] font-semibold leading-snug tracking-tight text-text-primary">
            {task.urgent && !onHold && (
              <span className="mr-1.5 inline-block size-2 -translate-y-px rounded-full bg-red-500 align-middle" title="Urgent" />
            )}
            {task.title}
          </p>
          {label && <p className="mt-0.5 line-clamp-2 text-xs text-text-secondary">{label}</p>}
          {state === 'blocked' && first && (
            <p className="mt-0.5 text-xs text-text-muted">
              After {firstOwner ?? 'someone'}: {partLabel(task.title, first.what) ?? 'their part'}
            </p>
          )}
          {hold === 'hold' && (
            <p className="mt-0.5 text-xs text-text-muted">
              Waiting on: {task.waitingOn}
              {task.waitingUntil && ` · follow up ${shortDate(task.waitingUntil)}`}
            </p>
          )}
          {hold === 'followUp' && (
            <p className="mt-0.5 text-xs font-medium text-text-danger">
              Follow up with {task.waitingOn}
              {task.waitingUntil && ` (due ${shortDate(task.waitingUntil)})`}: record the go-ahead or set a new date
            </p>
          )}
          {meta.length > 0 && <p className="mt-0.5 text-[11px] text-text-muted">{meta.join(' · ')}</p>}
        </button>
        {/* Narrow columns: date and hand-over sit under the text so the title keeps its width.
            With no date to show, they appear only on hover, over the top-right corner. */}
        {!showMeta && !onHold && (
          <div
            className={
              part.due || (task.urgent && state !== 'blocked')
                ? 'mt-1.5 flex items-center gap-1.5'
                : 'absolute right-2 top-2 hidden items-center gap-1 rounded-lg bg-surface-primary p-0.5 shadow-sm ring-1 ring-border-muted group-hover:flex focus-within:flex'
            }
          >
            {state !== 'blocked' && (
              <DueMenu partId={part.id} due={part.due} state={state} today={actions.today} urgent={task.urgent} align="left" />
            )}
            <GiveToMenu partId={part.id} ownerId={part.ownerId} board={board} />
          </div>
        )}
      </div>
      {showMeta && !onHold && (
        <>
          <GiveToMenu partId={part.id} ownerId={part.ownerId} board={board} />
          {state !== 'blocked' && (
            <DueMenu partId={part.id} due={part.due} state={state} today={actions.today} urgent={task.urgent} />
          )}
        </>
      )}
    </div>
  );
};

export default TaskRow;
