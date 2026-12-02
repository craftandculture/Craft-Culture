import type getPaymentsBoard from '../data/getPaymentsBoard';

/** The board as the Payments screen receives it */
export type PaymentsBoard = Awaited<ReturnType<typeof getPaymentsBoard>>;
