import { redirect } from 'next/navigation';

import getUserOrRedirect from '@/app/_auth/data/getUserOrRedirect';
import MarginsClient from '@/app/_margins/components/MarginsClient';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';

/**
 * Finance › Margins & Ageing
 *
 * Margin per invoice, customer and month, and stock age per owner. Staff
 * admins only: it shows landed cost and every customer's margin.
 */
const MarginsPage = async () => {
  const user = await getUserOrRedirect();

  if (user.role !== 'admin' || !isTeamMember(user)) {
    redirect('/platform');
  }

  return (
    <main className="container py-6">
      <MarginsClient />
    </main>
  );
};

export default MarginsPage;
