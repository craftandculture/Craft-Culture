import { redirect } from 'next/navigation';

import getUserOrRedirect from '@/app/_auth/data/getUserOrRedirect';
import isStaff from '@/app/_distribution/utils/isStaff';
import SessionDetailView from '@/app/_pricingCalculator/components/SessionDetailView';
import getSessionOrRedirect from '@/app/_pricingCalculator/data/getSessionOrRedirect';

interface PageProps {
  params: Promise<{
    sessionId: string;
  }>;
}

/**
 * Pricing session detail page
 *
 * Shows session details, variable configuration, and price preview
 */
const PricingSessionPage = async ({ params }: PageProps) => {
  // Staff only, checked here too: a shared layout is not re-rendered on client navigation
  const user = await getUserOrRedirect();
  if (!isStaff(user)) redirect('/platform');

  const { sessionId } = await params;

  const session = await getSessionOrRedirect(sessionId);

  return (
    <main className="container mx-auto max-w-6xl px-4 py-8 sm:px-6">
      <SessionDetailView session={session} />
    </main>
  );
};

export default PricingSessionPage;
