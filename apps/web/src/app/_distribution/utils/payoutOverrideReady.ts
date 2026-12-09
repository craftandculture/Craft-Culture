import { client } from '@/database/client';

let ready = false;

/**
 * Whether cons_owners.payout_override_from exists yet
 *
 * The migration that adds it can fail to run on a deploy; until it is there
 * an import-only owner is paid the import price alone, as before. Only a
 * positive answer is remembered.
 *
 * @example
 *   if (await payoutOverrideReady()) { ... }
 *
 * @returns True once the column is present
 */
const payoutOverrideReady = async () => {
  if (ready) return ready;

  const [row] = await client<{ found: number }[]>`
    SELECT COUNT(*)::int AS found FROM information_schema.columns
    WHERE table_name = 'cons_owners' AND column_name = 'payout_override_from'
  `;

  ready = (row?.found ?? 0) === 1;

  return ready;
};

export default payoutOverrideReady;
