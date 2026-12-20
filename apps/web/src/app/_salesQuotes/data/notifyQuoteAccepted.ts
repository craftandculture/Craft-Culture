import postTasksSlack from '@/app/_teamTasks/utils/postTasksSlack';
import type { SalesQuote, SalesQuoteAcceptance } from '@/database/schema';
import escapeSlackText from '@/lib/slack/escapeSlackText';
import serverConfig from '@/server.config';

/**
 * Tell the team in #tasks that a client accepted a quote
 *
 * Never throws: the client's acceptance is already saved, and a Slack outage
 * must not turn it into an error on their screen. The ops check "accepted
 * quote with no Zoho draft" chases it the next day either way.
 *
 * @param quote - The quote accepted
 * @param acceptance - What the client accepted
 * @returns Whether the post went
 */
const notifyQuoteAccepted = async (
  quote: Pick<SalesQuote, 'quoteRef' | 'client'>,
  acceptance: SalesQuoteAcceptance,
) => {
  const link = `${serverConfig.appUrl}/platform/admin/quote-builder`;
  const bottles = acceptance.lines.reduce((sum, line) => sum + line.bottles, 0);
  const value = `$${Math.round(acceptance.totalUsd).toLocaleString('en-US')}`;

  const text =
    `Quote accepted: *<${link}|${escapeSlackText(quote.quoteRef)}>* · ${escapeSlackText(quote.client)}\n` +
    `${escapeSlackText(acceptance.acceptedBy)} accepted ${acceptance.lines.length} ` +
    `${acceptance.lines.length === 1 ? 'line' : 'lines'}, ${bottles} bottles, ${value} In Bond. ` +
    'Check it and create the Zoho draft from the Quote Builder.';

  return postTasksSlack(text);
};

export default notifyQuoteAccepted;
