import serverConfig from '@/server.config';

import getWinelabsCreditsThisMonth from './getWinelabsCreditsThisMonth';
import WinelabsCapError from './WinelabsCapError';

/**
 * Refuse a batch before it starts if its planned calls would pass the month's cap
 *
 * winelabsFetch checks the cap call by call, but a call is only logged once it
 * has answered, so calls made together (or a batch of them) all see the same
 * spend and can overshoot together. Counting the whole batch first closes that.
 *
 * @example
 *   await assertWinelabsBudget(wines.length * 30);
 *
 * @param plannedCredits - The most credits the batch could spend
 * @returns The credits left this month after the batch's worst case
 * @throws WinelabsCapError when the batch would take the month past the cap
 */
const assertWinelabsBudget = async (plannedCredits: number) => {
  if (plannedCredits <= 0) return Number.POSITIVE_INFINITY;

  const cap = serverConfig.winelabsMonthlyCreditCap;
  const spent = await getWinelabsCreditsThisMonth();

  if (spent + plannedCredits > cap) {
    throw new WinelabsCapError(spent, cap, plannedCredits);
  }

  return cap - spent - plannedCredits;
};

export default assertWinelabsBudget;
