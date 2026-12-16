/**
 * Raised instead of calling Wine Labs once the month's credit cap is reached,
 * or before a batch whose planned calls would take the month past it, so the
 * caller can say so rather than skip silently
 */
class WinelabsCapError extends Error {
  constructor(spent: number, cap: number, planned?: number) {
    super(
      planned === undefined
        ? `Wine Labs credit cap reached: ${spent} of ${cap} credits used this month`
        : `Wine Labs credit cap: this needs up to ${planned} credits and ${spent} of ${cap} are used this month (${Math.max(0, cap - spent)} left). Try fewer wines.`,
    );
    this.name = 'WinelabsCapError';
  }
}

export default WinelabsCapError;
