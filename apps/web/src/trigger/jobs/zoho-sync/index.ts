/**
 * Zoho Books Sync Jobs
 *
 * Trigger.dev jobs for syncing data with Zoho Books accounting software.
 *
 * Only on-demand tasks remain. The scheduled sales-order (every 2 minutes),
 * invoice and payment syncs were removed in Dec 2026 (audit M2): they
 * duplicated the Vercel crons /api/cron/zoho-orders, zoho-invoices and
 * zoho-payments, and any `pnpm trigger:deploy` brought their schedules back,
 * which on 1 Dec 2026 used up the whole 12,500-call Zoho allowance. The Vercel
 * crons are the one definition of each sync.
 */

export { zohoCreateBillJob } from './zohoCreateBillJob';
export { zohoCreateInvoiceJob } from './zohoCreateInvoiceJob';
