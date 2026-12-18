'use server';

import { z } from 'zod';

import getCurrentUser from '@/app/_auth/data/getCurrentUser';
import isStaff from '@/app/_distribution/utils/isStaff';
import { renameDevice } from '@/app/_wms/utils/warehouseDevices';

/**
 * Name a warehouse scanner so staff can tell them apart, e.g. "Goods-in TC27"
 *
 * @param deviceId - The scanner
 * @param name - Up to 60 characters
 * @returns An error to show, or null
 */
const renameScanner = async (deviceId: string, name: string) => {
  const user = await getCurrentUser();
  if (!isStaff(user)) return { error: 'C&C staff only.' };
  const trimmed = name.trim();
  if (!z.string().uuid().safeParse(deviceId).success)
    return { error: 'Unknown scanner.' };
  if (!trimmed || trimmed.length > 60)
    return { error: 'Give the scanner a name of up to 60 characters.' };

  await renameDevice(deviceId, trimmed);
  return { error: null as string | null };
};

export default renameScanner;
