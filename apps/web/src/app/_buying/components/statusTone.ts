/**
 * Label and colour for a purchase's or line's status
 */
const statusTone: Record<string, { label: string; tone: string }> = {
  bought: { label: 'Bought', tone: 'bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-500/15 dark:text-slate-200 dark:ring-slate-700' },
  at_coterie: { label: 'At Coterie', tone: 'bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-900' },
  shipping: { label: 'Shipping', tone: 'bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-900' },
  landed: { label: 'Landed', tone: 'bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-900' },
  cancelled: { label: 'Cancelled', tone: 'bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-900' },
};

export default statusTone;
