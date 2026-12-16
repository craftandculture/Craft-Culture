'use client';

import PlatformErrorScreen from '@/app/(routes)/(platform)/PlatformErrorScreen';

/**
 * Error boundary for the logistics screens (shipments, invoices, freight quotes)
 */
const LogisticsError = ({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) => {
  return (
    <PlatformErrorScreen
      error={error}
      reset={reset}
      title="This screen failed to load"
      message="The logistics screen could not load. Retry, or report it with the reference below."
      showReference
    />
  );
};

export default LogisticsError;
