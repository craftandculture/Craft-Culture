import { redirect } from 'next/navigation';

import getUserOrRedirect from '@/app/_auth/data/getUserOrRedirect';
import PaymentsClient from '@/app/_payments/components/PaymentsClient';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';

/**
 * Finance › Payments
 *
 * Who owes us, what we owe, and what needs a person today. Staff admins only:
 * it shows every customer's and supplier's balances.
 */
const PaymentsPage = async () => {
  const user = await getUserOrRedirect();

  if (user.role !== 'admin' || !isTeamMember(user)) {
    redirect('/platform');
  }

  return (
    <main className="container py-6">
      <PaymentsClient />
    </main>
  );
};

export default PaymentsPage;
