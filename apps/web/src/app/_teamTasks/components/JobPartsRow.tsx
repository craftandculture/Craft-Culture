'use client';

import { useState } from 'react';

import DueChip from './DueChip';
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
 * title shows once and each part is its own line to tick and date. Parts
 * sharing one date show it once in the heading, their own date and hand-over
 * appearing on hover; a long job shows its first few and opens on request.
 */
const JobPartsRow = ({ task, rows, board, actions, showMeta }: JobPartsRowProps) => {
  const [expanded, setExpanded] = useState(false);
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
    // Ops-check jobs link to a list labelled with their own title
    task.linkLabel !== task.title && task.linkLabel,
    task.repeat && `Repeats ${task.repeat}`,
  ].filter(Boolean);

  // One date for every part: say it once, in the heading
  const first = rows[0]!;
  const shared =
    rows.every((r) => r.part.due === first.part.due && r.state === first.state) && first.state !== 'blocked'
      ? first
      : undefined;
  const LIMIT = 5;
  const shown = expanded ? rows : rows.slice(0, LIMIT);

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
      {shared && !onHold && (shared.part.due || task.urgent) && (
        <div className="mt-1.5">
          <DueChip due={shared.part.due} state={shared.state} showUndated={task.urgent} />
        </div>
      )}
      <ul className="mt-2 divide-y divide-border-muted/60">
        {shown.map(({ part, state }) => (
          <li key={part.id} className="group relative flex items-start gap-2.5 py-1.5">
            <TickBox
              label={`Mark "${part.what}" done`}
              checked={false}
              disabled={state === 'blocked' || onHold || actions.busy}
              onChange={() => actions.onTick(part.id, true)}
            />
            <div className="min-w-0 flex-1">
              <p className={`text-sm leading-snug ${state === 'blocked' ? 'text-text-muted' : 'text-text-primary'}`}>
                {partLabel(task.title, part.what) ?? part.what}
              </p>
              {!onHold && (
                <div
                  className={
                    shared
                      ? 'absolute right-0 top-1 hidden items-center gap-1 rounded-lg bg-surface-primary p-0.5 shadow-sm ring-1 ring-border-muted group-hover:flex focus-within:flex'
                      : 'mt-1 flex items-center gap-1.5'
                  }
                >
                  {state !== 'blocked' && (
                    <DueMenu partId={part.id} due={part.due} state={state} today={actions.today} urgent={task.urgent} align={shared ? 'right' : 'left'} />
                  )}
                  <GiveToMenu partId={part.id} ownerId={part.ownerId} board={board} />
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
      {rows.length > LIMIT && (
        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="mt-1 text-xs font-medium text-text-muted hover:text-text-primary"
        >
          {expanded ? 'Show fewer' : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
};

export default JobPartsRow;
