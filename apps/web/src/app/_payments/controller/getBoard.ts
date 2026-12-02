import { staffAdminProcedure } from '@/lib/trpc/procedures';

import getPaymentsBoard from '../data/getPaymentsBoard';

/**
 * The Payments board: who owes us, what we owe, and what needs a person
 *
 * @example
 *   const board = await trpcClient.payments.getBoard.query();
 */
const getBoard = staffAdminProcedure.query(async () => getPaymentsBoard());

export default getBoard;
