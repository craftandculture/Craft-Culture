import { client } from '@/database/client';

/**
 * The distributors a bottle can be bought to consign, replenish or pre-order
 *
 * @returns Active distributor partners, by name
 */
const getDistributors = async () =>
  client<{ id: string; name: string }[]>`
    SELECT id, business_name AS name
    FROM partners
    WHERE type = 'distributor' AND status = 'active'
    ORDER BY business_name
  `;

export default getDistributors;
