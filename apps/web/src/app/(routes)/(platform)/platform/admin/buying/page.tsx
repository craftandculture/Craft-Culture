import { redirect } from 'next/navigation';

import AdminPageHeader from '@/app/_admin/components/AdminPageHeader';
import getUserOrRedirect from '@/app/_auth/data/getUserOrRedirect';
import BuyingClient from '@/app/_buying/components/BuyingClient';
import isStaff from '@/app/_distribution/utils/isStaff';

export const dynamic = 'force-dynamic';

/**
 * Buying: every supplier invoice from the day it is bought, why each bottle
 * was bought, and where it is until it lands
 */
const BuyingPage = async () => {
  const user = await getUserOrRedirect();
  if (!isStaff(user)) redirect('/platform');

  return (
    <main className="container space-y-5 py-6">
      <AdminPageHeader
        title="Buying"
        description="What we bought, why, and where it is. Drop a supplier invoice to start."
        crumbs={[{ label: 'Logistics', href: '/platform/admin/logistics' }]}
      />
      <BuyingClient />
    </main>
  );
};

export default BuyingPage;
