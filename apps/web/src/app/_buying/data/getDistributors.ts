import { client } from '@/database/client';

/**
 * The distributors a bottle can be bought to consign, replenish or pre-order
 *
 * @returns Active distributor partners: the name staff use (City Drinks, not
 *   C D General Trading L.L.C) and the legal name Zoho holds
 */
const getDistributors = async () =>
  client<{ id: string; name: string; legalName: string }[]>`
    SELECT id,
           CASE
             WHEN business_name ~* '^c ?d general' THEN 'City Drinks'
             WHEN business_name ~* 'bottle store' THEN 'The Bottle Store'
             ELSE business_name
           END AS name,
           business_name AS "legalName"
    FROM partners
    WHERE type = 'distributor' AND status = 'active'
    ORDER BY business_name
  `;

export default getDistributors;
