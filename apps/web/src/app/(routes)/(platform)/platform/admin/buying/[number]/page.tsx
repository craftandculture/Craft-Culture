import { redirect } from 'next/navigation';

import getUserOrRedirect from '@/app/_auth/data/getUserOrRedirect';
import PurchaseClient from '@/app/_buying/components/PurchaseClient';
import isStaff from '@/app/_distribution/utils/isStaff';

export const dynamic = 'force-dynamic';

/**
 * One purchase (PUR-0014)
 */
const PurchasePage = async ({ params }: { params: Promise<{ number: string }> }) => {
  const user = await getUserOrRedirect();
  if (!isStaff(user)) redirect('/platform');
  const { number } = await params;

  return (
    <main className="container py-6">
      <PurchaseClient number={decodeURIComponent(number)} />
    </main>
  );
};

export default PurchasePage;
