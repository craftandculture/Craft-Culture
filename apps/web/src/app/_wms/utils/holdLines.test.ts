import { beforeEach, describe, expect, it, vi } from 'vitest';

/** Results handed to each awaited query inside the line transaction, in order */
const queued: unknown[][] = [];

/** The first builder method of each statement run in the transaction */
const statements: string[] = [];

/**
 * A stand-in for a Drizzle chain: every call chains, and awaiting it
 * resolves to the next queued result.
 */
const chain = (): unknown =>
  new Proxy(() => undefined, {
    get: (_target, prop) => {
      if (prop === 'then') {
        return (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          Promise.resolve(queued.shift() ?? []).then(resolve, reject);
      }

      return () => chain();
    },
    apply: () => chain(),
  });

/** The transaction handle: records which statement each chain starts with */
const tx = new Proxy(
  {},
  {
    get: (_target, prop) => (..._args: unknown[]) => {
      statements.push(String(prop));
      return chain();
    },
  },
);

const transaction = vi.fn(async (run: (db: unknown) => Promise<unknown>) => run(tx));
const db = { transaction };

vi.mock('@/database/client', () => ({ default: chain(), client: chain() }));

vi.mock('../data/getPickOnlyClaims', () => ({
  default: async () => ({ claimOf: () => 'unclaimed' }),
}));

const { holdLines } = await import('./holdStockForSalesOrder');

const line = (overrides: Record<string, unknown> = {}) => ({
  id: 'line-1',
  sku: '1013544-2020-06-00750',
  name: 'Chateau Mouton Rothschild 2020',
  description: null,
  quantity: 2,
  unit: 'Cases',
  ...overrides,
});

const hold = (lines: ReturnType<typeof line>[]) =>
  holdLines({ db, orderType: 'zoho', orderId: 'order-1', orderNumber: 'SO-1', lines });

describe('holdLines idempotency guard', () => {
  beforeEach(() => {
    queued.length = 0;
    statements.length = 0;
    transaction.mockClear();
  });

  it('leaves a line alone when it already has an active hold', async () => {
    // advisory lock, then the "already held?" read finds a hold
    queued.push([], [{ id: 'existing-hold' }]);

    const result = await hold([line()]);

    expect(result).toEqual({ held: 0, short: [] });
    expect(statements).toEqual(['execute', 'select']);
  });

  it('takes the line lock before checking for an existing hold', async () => {
    queued.push([], [{ id: 'existing-hold' }]);

    await hold([line()]);

    expect(statements[0]).toBe('execute');
    expect(statements).not.toContain('insert');
    expect(statements).not.toContain('update');
  });

  it('holds a line that is not held yet, once', async () => {
    queued.push(
      [], // advisory lock
      [], // not held yet
      [
        {
          id: 'stock-1',
          lwin18: '1013544-2020-06-00750',
          ownerId: 'owner-1',
          productName: 'Chateau Mouton Rothschild 2020',
          caseConfig: 6,
          availableCases: 5,
          pickOnly: false,
        },
      ],
      [{ id: 'stock-1' }], // guarded stock update
      [], // reservation insert
    );

    const result = await hold([line()]);

    expect(result).toEqual({ held: 2, short: [] });
    expect(statements.filter((s) => s === 'insert')).toHaveLength(1);
  });

  it('opens no transaction for a line with nothing to hold', async () => {
    const result = await hold([line({ quantity: 0 }), line({ id: 'line-2', sku: null })]);

    expect(result).toEqual({ held: 0, short: [] });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('checks each line under its own lock, so a held line does not stop the next', async () => {
    queued.push([], [{ id: 'held' }], [], [{ id: 'held-too' }]);

    const result = await hold([line(), line({ id: 'line-2' })]);

    expect(result).toEqual({ held: 0, short: [] });
    expect(transaction).toHaveBeenCalledTimes(2);
  });
});
