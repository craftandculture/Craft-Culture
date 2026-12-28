import {
  STOCK_CHECK_GROUPS,
  STOCK_CHECK_GROUP_ORDER,
} from '../constants/stockCheckSettings';
import type { StockCheckGroup, StockCheckSeverity } from '../types/StockCheck';

export interface StockCheckSlackSummary {
  /** When the run finished */
  ranAt: Date;
  shadow: boolean;
  capped: boolean;
  fixesDue: number;
  applied: number;
  skipped: number;
  /** Open findings per group, with the worst severity and the biggest check */
  groups: Partial<
    Record<StockCheckGroup, { open: number; new: number; worst: StockCheckSeverity; top: string | null }>
  >;
  /** The Stock Explorer review, as a full URL */
  reviewUrl: string;
}

const DOT: Record<StockCheckSeverity, string> = { red: '🔴', amber: '🟠', info: '⚪' };

/**
 * The stock checker's morning post, in the approved agent layout
 *
 * Header, a small table of open findings per group, then one line per group
 * with a 🔴🟠⚪ dot. An incoming webhook cannot open a thread, so the detail
 * stays in the review queue the post links to, not in Slack.
 *
 * @example
 *   await postSlackWebhook(env, formatStockCheckSlack(summary));
 *
 * @param summary - The run's counts
 * @returns The Slack payload: fallback text plus blocks
 */
const formatStockCheckSlack = (summary: StockCheckSlackSummary) => {
  const day = summary.ranAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' });
  const totalOpen = STOCK_CHECK_GROUP_ORDER.reduce((sum, g) => sum + (summary.groups[g]?.open ?? 0), 0);

  const fixLine = summary.capped
    ? `🔴 ${summary.fixesDue} safe fixes were due, over the limit of 200, so none were applied. Check what changed before the next run.`
    : summary.shadow
      ? `Shadow week: ${summary.fixesDue} safe fix${summary.fixesDue === 1 ? '' : 'es'} would have been made; none applied.`
      : `Fixed ${summary.applied} on its own${summary.skipped ? ` (${summary.skipped} skipped)` : ''}. Undo any of them in Stock Explorer.`;

  const rows = STOCK_CHECK_GROUP_ORDER.map((group) => {
    const entry = summary.groups[group];
    return `${STOCK_CHECK_GROUPS[group].label.padEnd(10)}${String(entry?.open ?? 0).padStart(5)}${String(entry?.new ?? 0).padStart(6)}`;
  });
  const table = ['Group      Open   New', ...rows].join('\n');

  const lines = STOCK_CHECK_GROUP_ORDER.flatMap((group) => {
    const entry = summary.groups[group];
    if (!entry?.open) return [];
    return [`${DOT[entry.worst]} *${STOCK_CHECK_GROUPS[group].label}*: ${entry.open} to decide${entry.top ? ` · ${entry.top}` : ''}`];
  });

  const text = `Stock checks ${day}: ${totalOpen} need a decision. ${fixLine}`;

  return {
    text,
    blocks: [
      { type: 'header', text: { type: 'plain_text', text: `Stock checks · ${day}${summary.shadow ? ' · shadow' : ''}` } },
      { type: 'section', text: { type: 'mrkdwn', text: `*${totalOpen}* need a decision. ${fixLine}` } },
      { type: 'section', text: { type: 'mrkdwn', text: `\`\`\`${table}\`\`\`` } },
      ...(lines.length ? [{ type: 'section', text: { type: 'mrkdwn', text: lines.join('\n') } }] : []),
      { type: 'context', elements: [{ type: 'mrkdwn', text: `<${summary.reviewUrl}|Review in Stock Explorer>` }] },
    ],
  };
};

export default formatStockCheckSlack;
