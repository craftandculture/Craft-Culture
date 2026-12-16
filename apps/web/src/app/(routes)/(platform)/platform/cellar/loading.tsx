import Skeleton from '@/app/_ui/components/Skeleton/Skeleton';

/**
 * Loading skeleton for the Private Cellar
 *
 * Quiet by design (cellar UI restraint): a title and a few neutral rows.
 * The layout already draws the tabs and the page padding.
 */
const CellarLoading = () => {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-56" />
      {[...Array(6)].map((_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-lg" />
      ))}
    </div>
  );
};

export default CellarLoading;
