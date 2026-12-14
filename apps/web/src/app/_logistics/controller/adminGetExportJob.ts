import { TRPCError } from '@trpc/server';
import { desc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import db from '@/database/client';
import {
  exportInvoices,
  logisticsDocuments,
  logisticsJobs,
  logisticsMovementBonds,
  logisticsShipmentActivityLogs,
  logisticsShipments,
  users,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { bondStatus } from '../utils/bondStatus';
import { EXPORT_STAGES, exportModeOf } from '../utils/exportStages';

/**
 * One export job: its details, documents, bond and history
 *
 * Every issued export invoice linked to the job is listed among its documents
 * even before its PDF has been filed as a document row, marked as coming from
 * the export invoice so it cannot be removed from here.
 *
 * @example
 *   await trpcClient.logistics.admin.exports.getOne.query({ shipmentId });
 */
const adminGetExportJob = adminProcedure
  .input(z.object({ shipmentId: z.string().uuid() }))
  .query(async ({ input: { shipmentId } }) => {
    const [row] = await db
      .select({ job: logisticsJobs, shipment: logisticsShipments, bond: logisticsMovementBonds })
      .from(logisticsJobs)
      .innerJoin(logisticsShipments, eq(logisticsShipments.id, logisticsJobs.shipmentId))
      .leftJoin(logisticsMovementBonds, eq(logisticsMovementBonds.shipmentId, logisticsJobs.shipmentId))
      .where(eq(logisticsJobs.shipmentId, shipmentId));

    if (!row) throw new TRPCError({ code: 'NOT_FOUND', message: 'Export job not found' });

    const { job, shipment, bond } = row;
    const today = dubaiToday();

    // The first export invoice, then any added after it, in that order
    const linkedIds = [...new Set([job.exportInvoiceId, ...job.additionalExportInvoiceIds].filter((id): id is string => !!id))];

    const [documentRows, history, linkedRows] = await Promise.all([
      db
        .select({
          id: logisticsDocuments.id,
          documentType: logisticsDocuments.documentType,
          fileName: logisticsDocuments.fileName,
          fileUrl: logisticsDocuments.fileUrl,
          uploadedAt: logisticsDocuments.uploadedAt,
        })
        .from(logisticsDocuments)
        .where(eq(logisticsDocuments.shipmentId, shipmentId))
        .orderBy(desc(logisticsDocuments.uploadedAt)),
      db
        .select({
          id: logisticsShipmentActivityLogs.id,
          notes: logisticsShipmentActivityLogs.notes,
          action: logisticsShipmentActivityLogs.action,
          createdAt: logisticsShipmentActivityLogs.createdAt,
          userName: users.name,
        })
        .from(logisticsShipmentActivityLogs)
        .leftJoin(users, eq(users.id, logisticsShipmentActivityLogs.userId))
        .where(eq(logisticsShipmentActivityLogs.shipmentId, shipmentId))
        .orderBy(desc(logisticsShipmentActivityLogs.createdAt))
        .limit(100),
      linkedIds.length > 0
        ? db
            .select({
              id: exportInvoices.id,
              number: exportInvoices.number,
              status: exportInvoices.status,
              pdfUrl: exportInvoices.pdfUrl,
              issuedAt: exportInvoices.issuedAt,
            })
            .from(exportInvoices)
            .where(inArray(exportInvoices.id, linkedIds))
        : Promise.resolve([]),
    ]);

    /*
      The day each reached stage happened. Jobs from before the dates were kept
      fall back to the shipment's own dates, then to when the stage was last
      clicked into, so the strip is never blank.
    */
    const stageIndex = EXPORT_STAGES.findIndex((s) => s.key === job.stage);
    const stageDates: Record<string, string> = {};
    EXPORT_STAGES.forEach((s, i) => {
      if (i > stageIndex) return;
      const stored = job.stageDates?.[s.key];
      const clickedInto = history.find((h) => h.action === 'status_changed' && h.notes?.endsWith(`→ ${s.label}`));
      const fallback =
        (s.key === 'booking_received' && job.createdAt) ||
        (s.key === 'shipped' && shipment.atd) ||
        (s.key === 'docs_sent' && shipment.deliveredAt) ||
        clickedInto?.createdAt;
      const day = stored ?? (fallback ? dubaiToday(fallback) : null);
      if (day) stageDates[s.key] = day;
    });

    const linkedInvoices = linkedIds.flatMap((id) => linkedRows.filter((r) => r.id === id));

    const documents = documentRows.map((d) => ({ ...d, fromExportInvoice: false }));
    for (const linked of [...linkedInvoices].reverse()) {
      if (linked.status !== 'issued' || !linked.pdfUrl || documents.some((d) => d.fileUrl === linked.pdfUrl)) continue;
      documents.unshift({
        id: `export-invoice-${linked.id}`,
        documentType: 'commercial_invoice',
        fileName: `${linked.number ?? 'Export invoice'}.pdf`,
        fileUrl: linked.pdfUrl,
        uploadedAt: linked.issuedAt ?? job.updatedAt,
        fromExportInvoice: true,
      });
    }

    return {
      today,
      shipmentId,
      shipmentNumber: shipment.shipmentNumber,
      shipmentType: shipment.type,
      jobNumber: job.jobNumber,
      stage: job.stage,
      stageDates,
      mode: exportModeOf(shipment.transportMode, job.bondedTransfer),
      clientName: job.clientName,
      zohoCustomerId: job.zohoCustomerId,
      originCity: shipment.originCity,
      originCountry: shipment.originCountry,
      destinationCity: shipment.destinationCity,
      destinationCountry: shipment.destinationCountry,
      carrierName: shipment.carrierName,
      totalCases: shipment.totalCases ?? 0,
      totalBottles: shipment.totalBottles ?? 0,
      awbNumber: shipment.awbNumber,
      blNumber: shipment.blNumber,
      notes: shipment.internalNotes,
      invoiceNumber: job.invoiceNumber,
      invoiceValue: job.invoiceValue,
      invoiceCurrency: job.invoiceCurrency,
      additionalInvoices: job.additionalInvoices,
      linkedInvoices,
      createdAt: job.createdAt,
      documents,
      history,
      bond: bond
        ? {
            goodsValue: bond.goodsValue,
            bondAmount: bond.bondAmount,
            currency: bond.currency,
            declarationNumber: bond.declarationNumber,
            paidOn: bond.paidOn,
            arrivedOn: bond.arrivedOn,
            stampedOn: bond.stampedOn,
            claimSubmittedOn: bond.claimSubmittedOn,
            refundedOn: bond.refundedOn,
            refundAmount: bond.refundAmount,
            ...bondStatus(bond, today),
          }
        : null,
    };
  });

export default adminGetExportJob;
