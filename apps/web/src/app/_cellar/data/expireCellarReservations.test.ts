import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Results handed to each awaited query outside the transaction, in order */
const queued: unknown[][] = [];

/** Results handed to each awaited query inside the transaction, in order */
const txQueued: unknown[][] = [];

/**
 * A stand-in for a Drizzle chain: every call chains, and awaiting it resolves
 * to the next result from the given queue.
 */
const chain = (queue: unknown[][]): unknown =>
  new Proxy(() => undefined, {
    get: (_target, prop) => {
      if (prop === 'then') {
        return (
          resolve: (value: unknown) => unknown,
          reject: (reason: unknown) => unknown,
        ) => Promise.resolve(queue.shift() ?? []).then(resolve, reject);
      }

      return () => chain(queue);
    },
    apply: () => chain(queue),
  });

const tx = new Proxy({}, { get: () => () => chain(txQueued) });

const transaction = vi.fn(async (run: (handle: unknown) => Promise<unknown>) =>
  run(tx),
);

const db = new Proxy(
  {},
  {
    get: (_target, prop) =>
      prop === 'transaction' ? transaction : () => chain(queued),
  },
);

const releasePurchaseHolds = vi.fn();
const createNotification = vi.fn();

vi.mock('@/database/client', () => ({ default: db }));

vi.mock('@/app/_consignment/utils/releasePurchaseHolds', () => ({
  default: releasePurchaseHolds,
}));

vi.mock('@/app/_notifications/utils/createNotification', () => ({
  default: createNotification,
}));

vi.mock('@/utils/logger', () => ({
  default: { info: vi.fn(), error: vi.fn(), warn: vi.fn() },
}));

const { default: expireCellarReservations } = await import(
  './expireCellarReservations'
);

const purchase = (n: number) => ({
  id: `p-${n}`,
  purchaseNumber: `CP-${n}`,
  buyerPartnerId: `partner-${n}`,
  totalUsd: 100,
});

describe('expireCellarReservations', () => {
  beforeEach(() => {
    queued.length = 0;
    txQueued.length = 0;
    transaction.mockClear();
    releasePurchaseHolds.mockReset();
    createNotification.mockReset();
    createNotification.mockResolvedValue(undefined);
  });

  it('closes and releases each purchase inside one transaction', async () => {
    queued.push([purchase(1)], [{ userId: 'owner-1' }], []);
    txQueued.push([{ id: 'p-1' }]);
    releasePurchaseHolds.mockResolvedValue(2);

    const result = await expireCellarReservations();

    expect(result).toEqual({ expired: 1, failed: 0 });
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(releasePurchaseHolds).toHaveBeenCalledWith(
      expect.anything(),
      'p-1',
      'CP-1 expired unpaid',
    );
    expect(createNotification).toHaveBeenCalledTimes(1);
  });

  it('carries on with the batch, and notifies nobody, when a release fails', async () => {
    queued.push([purchase(1), purchase(2)], [{ userId: 'owner-2' }], []);
    txQueued.push([{ id: 'p-1' }], [{ id: 'p-2' }]);
    releasePurchaseHolds
      .mockRejectedValueOnce(new Error('connection dropped'))
      .mockResolvedValueOnce(1);

    const result = await expireCellarReservations();

    expect(result).toEqual({ expired: 1, failed: 1 });
    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(createNotification).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'owner-2' }),
    );
  });

  it('skips a purchase that was paid for in the meantime', async () => {
    queued.push([purchase(1)]);
    txQueued.push([]);

    const result = await expireCellarReservations();

    expect(result).toEqual({ expired: 0, failed: 0 });
    expect(releasePurchaseHolds).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
  });

  it('does not count or notify a purchase whose close fails', async () => {
    queued.push([purchase(1)]);
    transaction.mockRejectedValueOnce(new Error('connection dropped'));

    const result = await expireCellarReservations();

    expect(result).toEqual({ expired: 0, failed: 1 });
    expect(releasePurchaseHolds).not.toHaveBeenCalled();
    expect(createNotification).not.toHaveBeenCalled();
  });

  it('still counts the expiry when looking up who to tell fails', async () => {
    queued.push(
      [purchase(1)],
      Promise.reject(new Error('lookup failed')) as unknown as unknown[],
    );
    txQueued.push([{ id: 'p-1' }]);
    releasePurchaseHolds.mockResolvedValue(1);

    const result = await expireCellarReservations();

    expect(result).toEqual({ expired: 1, failed: 0 });
    expect(createNotification).not.toHaveBeenCalled();
  });
});
