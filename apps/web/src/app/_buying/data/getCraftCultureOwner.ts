import { client } from '@/database/client';

/**
 * Craft & Culture's own partner record, the owner bought wine arrives under
 *
 * There can be more than one record whose name matches; the one that already
 * owns the most stock is the one goods-in should keep using.
 *
 * @returns The partner, or null when none is on file
 */
const getCraftCultureOwner = async () => {
  const [row] = await client<{ id: string; name: string }[]>`
    SELECT p.id, p.business_name AS name
    FROM partners p
    WHERE p.business_name ~* 'craft.*culture'
    ORDER BY (SELECT COUNT(*) FROM wms_stock s WHERE s.owner_id = p.id) DESC, p.created_at
    LIMIT 1
  `;

  return row ?? null;
};

export default getCraftCultureOwner;
