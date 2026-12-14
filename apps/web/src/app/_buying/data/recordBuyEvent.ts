import { client } from '@/database/client';

/**
 * Add a line to a purchase's history
 *
 * @param purchaseId - The purchase
 * @param text - What happened, in plain words
 * @param user - Who did it (null for the system)
 */
const recordBuyEvent = async (
  purchaseId: string,
  text: string,
  user: { id: string; name?: string | null } | null,
) => {
  await client`
    INSERT INTO buy_events (purchase_id, text, by_user, by_name)
    VALUES (${purchaseId}, ${text}, ${user?.id ?? null}, ${user?.name ?? (user ? null : 'Index')})
  `;
};

export default recordBuyEvent;
