import { randomUUID } from 'crypto';

import saveAgentReport from '@/app/_agentTeam/data/saveAgentReport';
import postSlackWebhook from '@/lib/slack/postSlackWebhook';
import serverConfig from '@/server.config';
import logger from '@/utils/logger';

import applyStockCheckFixes from './applyStockCheckFixes';
import getOpenFindingCounts from './getOpenFindingCounts';
import loadStockCheckInputs from './loadStockCheckInputs';
import stockCheckTablesReady from './stockCheckTablesReady';
import syncStockCheckFindings from './syncStockCheckFindings';
import {
  STOCK_CHECKS,
  STOCK_CHECK_AGENT_ID,
  STOCK_CHECK_GROUPS,
  STOCK_CHECK_GROUP_ORDER,
  STOCK_CHECK_SLACK_ENV,
  STOCK_EXPLORER_URL,
} from '../constants/stockCheckSettings';
import formatStockCheckSlack from '../utils/formatStockCheckSlack';
import isStockCheckShadow from '../utils/isStockCheckShadow';
import planStockChecks from '../utils/planStockChecks';

/**
 * One stock checker run: scan, fix what is safe, queue the rest, report
 *
 * 1. Load the data and plan every check (planStockChecks).
 * 2. Safe fixes: applied and logged, or in shadow mode (STOCK_CHECK_SHADOW
 *    not 'off') or over the cap of 200, only recorded as "would fix".
 * 3. Findings written, cleared ones resolved; Team Tasks picks them up on its
 *    next ops-check sync.
 * 4. A report for the Home "From your agents" card, and on the nightly run a
 *    Slack post to #agent-stock (skipped with a log line when the webhook is
 *    not set).
 *
 * @example
 *   const summary = await runStockCheck({ postToSlack: true });
 *
 * @param options.postToSlack - Post the summary (the nightly run does; Run now does not)
 * @returns The run's counts
 */
const runStockCheck = async ({ postToSlack }: { postToSlack: boolean }) => {
  if (!(await stockCheckTablesReady())) {
    logger.error('[StockCheck] Tables missing: the migration has not run. Nothing checked.');
    return { ran: false as const, reason: 'The stock checker tables do not exist yet' };
  }

  const startedAt = new Date();
  const runId = randomUUID();
  const shadow = isStockCheckShadow();

  const inputs = await loadStockCheckInputs(startedAt);
  const plan = planStockChecks(inputs);

  const outcome = await applyStockCheckFixes(runId, plan.fixes, { apply: !shadow && !plan.capped });

  // Every check ran, except Zoho's when Zoho could not be read
  const ranChecks = Object.keys(STOCK_CHECKS).filter(
    (key) => key !== 'zoho-cleanup' || inputs.zohoCleanupCount !== null,
  );
  const synced = await syncStockCheckFindings(plan.findings, ranChecks);
  const groups = await getOpenFindingCounts(startedAt);

  const summary = {
    ranAt: new Date(),
    shadow,
    capped: plan.capped,
    fixesDue: plan.fixes.length,
    applied: outcome.applied,
    skipped: outcome.skipped,
    groups,
    reviewUrl: `${serverConfig.appUrl}${STOCK_EXPLORER_URL}?review=1`,
  };
  const slack = formatStockCheckSlack(summary);

  const red = plan.findings.filter((f) => f.severity === 'red');
  await saveAgentReport({
    agentId: STOCK_CHECK_AGENT_ID,
    title: slack.text.slice(0, 200),
    content: slack.text,
    shadow,
    needsYou: red.slice(0, 15).map((f) => ({
      title: `${f.title}: ${f.context.productName ?? f.recordKey}`.slice(0, 200),
      detail: f.what.slice(0, 600),
      suggestion: f.advice?.slice(0, 400) ?? null,
      owner: STOCK_CHECK_GROUPS[f.group].label,
      link: `${STOCK_EXPLORER_URL}?review=1`,
    })),
    drafts: [],
    handled: STOCK_CHECK_GROUP_ORDER.flatMap((group) => {
      const count = plan.fixes.filter((fix) => fix.group === group).length;
      if (!count) return [];
      return [
        {
          title: `${STOCK_CHECK_GROUPS[group].label}: ${count} safe fix${count === 1 ? '' : 'es'} ${shadow || plan.capped ? 'would be made' : 'found'}`,
          detail: null,
          suggestion: null,
          owner: null,
          link: `${STOCK_EXPLORER_URL}?fixes=1`,
        },
      ];
    }),
  });

  if (postToSlack) {
    if (!process.env[STOCK_CHECK_SLACK_ENV]) {
      logger.info(`[StockCheck] ${STOCK_CHECK_SLACK_ENV} is not set; Slack post skipped`);
    } else {
      try {
        await postSlackWebhook(STOCK_CHECK_SLACK_ENV, slack);
      } catch (error) {
        logger.error('[StockCheck] Slack post failed', {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return {
    ran: true as const,
    runId,
    shadow,
    capped: plan.capped,
    fixesDue: plan.fixes.length,
    ...outcome,
    findings: plan.findings.length,
    created: synced.created,
    resolved: synced.resolved,
  };
};

export default runStockCheck;
