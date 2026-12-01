import { client } from '@/database/client';

let ready = false;

/**
 * Whether the November statement columns exist yet
 *
 * Strasky's flat logistics, Alain's freight recovery cap and a cost set by
 * hand on an outright line all arrive with one migration, which can fail to
 * run on a deploy. Until all five columns exist the statements read as they
 * did before. Only a positive answer is remembered.
 *
 * @example
 *   if (await novemberRulesReady()) { ... }
 *
 * @returns True once every column is present
 */
const novemberRulesReady = async () => {
  if (ready) return ready;

  const [row] = await client<{ found: number }[]>`
    SELECT COUNT(*)::int AS found FROM information_schema.columns
    WHERE (table_name = 'cons_owners' AND column_name IN
            ('payout_logistics_per_bottle', 'payout_logistics_from', 'freight_recovery_total'))
       OR (table_name = 'cons_outright_owners' AND column_name IN
            ('cost_per_bottle', 'cost_note'))
  `;

  ready = (row?.found ?? 0) === 5;

  return ready;
};

export default novemberRulesReady;
