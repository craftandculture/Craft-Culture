'use client';

import PlatformErrorScreen from '@/app/(routes)/(platform)/PlatformErrorScreen';

/**
 * Error boundary for the distributor portal
 */
const DistributorError = ({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) => {
  return (
    <PlatformErrorScreen
      error={error}
      reset={reset}
      title="This page could not be loaded"
      message="Please try again. If it keeps happening, contact support and we will look into it."
    />
  );
};

export default DistributorError;
