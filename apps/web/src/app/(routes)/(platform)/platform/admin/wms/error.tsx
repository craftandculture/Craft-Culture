'use client';

import PlatformErrorScreen from '@/app/(routes)/(platform)/PlatformErrorScreen';

/**
 * Error boundary for WMS scanner screens; Retry re-renders the failed screen, so an operator on flaky warehouse Wi-Fi is never left on a blank page
 */
const WMSError = ({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) => {
  return (
    <PlatformErrorScreen
      error={error}
      reset={reset}
      title="This screen failed to load"
      message="The warehouse screen could not load, often because the Wi-Fi dropped. Tap Retry to try again."
      showReference
    />
  );
};

export default WMSError;
