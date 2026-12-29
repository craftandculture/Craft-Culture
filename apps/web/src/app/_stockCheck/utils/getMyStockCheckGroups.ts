import { STOCK_CHECK_GROUPS, STOCK_CHECK_GROUP_ORDER } from '../constants/stockCheckSettings';

/**
 * The review groups a person looks after, by the Team Tasks owner list
 *
 * Kevin gets identity and ownership, Sophie prices, the warehouse and Laraine
 * pack, BOE and repacks. Someone on no list looks after nothing by default.
 *
 * @example
 *   getMyStockCheckGroups('sophie@craftculture.xyz'); // ['price']
 *
 * @param email - The signed-in person's email
 * @returns Their groups, in display order
 */
const getMyStockCheckGroups = (email: string | null | undefined) => {
  const me = (email ?? '').trim().toLowerCase();
  return STOCK_CHECK_GROUP_ORDER.filter((group) =>
    STOCK_CHECK_GROUPS[group].owners.some((owner) => owner.toLowerCase() === me),
  );
};

export default getMyStockCheckGroups;
