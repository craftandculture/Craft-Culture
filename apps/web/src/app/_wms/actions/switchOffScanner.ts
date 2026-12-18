'use server';

import { z } from 'zod';

import getCurrentUser from '@/app/_auth/data/getCurrentUser';
import isStaff from '@/app/_distribution/utils/isStaff';
import postWarehouseSlack from '@/app/_wms/utils/postWarehouseSlack';
import { revokeDevice } from '@/app/_wms/utils/warehouseDevices';
import logger from '@/utils/logger';

/**
 * Switch one warehouse scanner off, e.g. when it is lost
 *
 * Its token stops working and its sessions end at once; every other scanner
 * stays signed in. If it is found again, it signs in with the PIN as new.
 *
 * @param deviceId - The scanner
 * @returns An error to show, or null
 */
const switchOffScanner = async (deviceId: string) => {
  const user = await getCurrentUser();
  if (!isStaff(user) || !user) return { error: 'C&C staff only.' };
  if (!z.string().uuid().safeParse(deviceId).success)
    return { error: 'Unknown scanner.' };

  const ended = await revokeDevice(deviceId, user.email);
  logger.warn('[Warehouse sign-in] Scanner switched off', {
    deviceId,
    by: user.email,
    ended,
  });
  await postWarehouseSlack(
    `:no_entry: A warehouse scanner was switched off by ${user.name || user.email}. ` +
      'It is signed out and must sign in with the PIN to be used again.',
  );
  return { error: null as string | null };
};

export default switchOffScanner;
