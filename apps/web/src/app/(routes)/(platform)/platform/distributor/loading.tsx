import Skeleton from '@/app/_ui/components/Skeleton/Skeleton';

/**
 * Loading skeleton for the distributor portal: header, KPI tiles and list rows
 */
const DistributorLoading = () => {
  return (
    <div className="container mx-auto max-w-[1400px] px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-5 w-72 max-w-full" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-lg" />
          ))}
        </div>
        {[...Array(5)].map((_, i) => (
          <Skeleton key={i} className="h-14 w-full rounded-lg" />
        ))}
      </div>
    </div>
  );
};

export default DistributorLoading;
