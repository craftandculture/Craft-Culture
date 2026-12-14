import { TRPCError } from '@trpc/server';
import { eq } from 'drizzle-orm';

import dubaiToday from '@/app/_teamTasks/utils/dubaiToday';
import db from '@/database/client';
import {
  logisticsJobs,
  logisticsMovementBonds,
  logisticsShipmentActivityLogs,
  logisticsShipments,
} from '@/database/schema';
import { adminProcedure } from '@/lib/trpc/procedures';

import { exportStageMessage } from '../notifications/logisticsSlackMessages';
import queueLogisticsSlack from '../notifications/queueLogisticsSlack';
import { updateExportJobSchema } from '../schemas/exportJobSchemas';
import { EXPORT_MODES, EXPORT_STAGES, stageLabel } from '../utils/exportStages';

/** A stage's day as a moment: midday in Dubai, so it reads as that day anywhere */
const dayAsMoment = (day: string) => new Date(`${day}T08:00:00Z`);

const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/**
 * Edit an export job, or move it to another stage
 *
 * A stage change also sets the shipment's status to the matching one, so the
 * shipments list and dashboard agree with the job. Switching a job to a bonded
 * transfer gives it a movement bond; switching away keeps the bond's record.
 *
 * Each stage keeps the day it happened. Moving on dates the new stage (and
 * any skipped ones) today; moving back clears the dates of the stages undone.
 * A day can be corrected with `stageDate`; the shipped and docs-sent days
 * also set the shipment's departure and delivery dates.
 *
 * @example
 *   await trpcClient.logistics.admin.exports.update.mutate({ shipmentId, stage: 'shipped' });
 */
const adminUpdateExportJob = adminProcedure
  .input(updateExportJobSchema)
  .mutation(async ({ input, ctx: { user } }) => {
    const { shipmentId } = input;

    const [current] = await db
      .select({
        job: logisticsJobs,
        status: logisticsShipments.status,
        originCity: logisticsShipments.originCity,
        destinationCity: logisticsShipments.destinationCity,
        carrierName: logisticsShipments.carrierName,
        awbNumber: logisticsShipments.awbNumber,
        blNumber: logisticsShipments.blNumber,
      })
      .from(logisticsJobs)
      .innerJoin(logisticsShipments, eq(logisticsShipments.id, logisticsJobs.shipmentId))
      .where(eq(logisticsJobs.shipmentId, shipmentId));

    if (!current) throw new TRPCError({ code: 'NOT_FOUND', message: 'Export job not found' });

    const mode = input.mode ? EXPORT_MODES.find((m) => m.key === input.mode)! : null;
    const stage = input.stage ? EXPORT_STAGES.find((s) => s.key === input.stage)! : null;
    const stageChanged = stage && stage.key !== current.job.stage;

    const today = dubaiToday();
    const before = current.job.stageDates ?? {};
    const stageDates: Record<string, string> = { ...before };
    if (stageChanged) {
      const target = EXPORT_STAGES.findIndex((s) => s.key === stage.key);
      EXPORT_STAGES.forEach((s, i) => {
        if (i > target) delete stageDates[s.key];
        else if (!stageDates[s.key])
          stageDates[s.key] = s.key === 'booking_received' ? dubaiToday(current.job.createdAt) : today;
      });
    }
    const dateEdit = input.stageDate;
    if (dateEdit) {
      if (dateEdit.date) stageDates[dateEdit.stage] = dateEdit.date;
      else delete stageDates[dateEdit.stage];
    }
    const datesChanged = JSON.stringify(stageDates) !== JSON.stringify(before);
    const dayChanged = (key: string) => (stageDates[key] ?? null) !== (before[key] ?? null);
    const editedDay = dateEdit && dayChanged(dateEdit.stage) ? dateEdit : null;

    await db.transaction(async (tx) => {
      await tx
        .update(logisticsJobs)
        .set({
          ...(input.clientName !== undefined && { clientName: input.clientName }),
          ...(input.zohoCustomerId !== undefined && { zohoCustomerId: input.zohoCustomerId }),
          ...(input.invoiceNumber !== undefined && { invoiceNumber: input.invoiceNumber }),
          ...(input.invoiceValue !== undefined && { invoiceValue: input.invoiceValue }),
          ...(input.invoiceCurrency !== undefined && { invoiceCurrency: input.invoiceCurrency }),
          ...(input.exportInvoiceId !== undefined && { exportInvoiceId: input.exportInvoiceId }),
          ...(input.additionalInvoices !== undefined && { additionalInvoices: input.additionalInvoices }),
          ...(input.additionalExportInvoiceIds !== undefined && {
            additionalExportInvoiceIds: input.additionalExportInvoiceIds,
          }),
          ...(mode && { bondedTransfer: mode.bonded }),
          ...(stage && { stage: stage.key }),
          ...(datesChanged && { stageDates }),
        })
        .where(eq(logisticsJobs.shipmentId, shipmentId));

      await tx
        .update(logisticsShipments)
        .set({
          ...(input.originCity !== undefined && { originCity: input.originCity }),
          ...(input.originCountry !== undefined && { originCountry: input.originCountry }),
          ...(input.destinationCity !== undefined && { destinationCity: input.destinationCity }),
          ...(input.destinationCountry !== undefined && { destinationCountry: input.destinationCountry }),
          ...(input.carrierName !== undefined && { carrierName: input.carrierName }),
          ...(input.awbNumber !== undefined && { awbNumber: input.awbNumber }),
          ...(input.blNumber !== undefined && { blNumber: input.blNumber }),
          ...(input.notes !== undefined && { internalNotes: input.notes }),
          ...(input.totalCases !== undefined && { totalCases: input.totalCases ?? 0 }),
          ...(input.totalBottles !== undefined && { totalBottles: input.totalBottles ?? 0 }),
          ...(mode && { transportMode: mode.transportMode }),
          ...(input.shipmentType && { type: input.shipmentType }),
          ...(stageChanged && { status: stage.status }),
          /*
            The shipped and docs-sent days are the shipment's departure and
            delivery. Moving the job back clears those days, so it clears the
            shipment's dates too; before, they stayed and a booked job read
            as departed and delivered (EXP-CNC/26/0041, 14 Dec).
          */
          ...(dayChanged('shipped') && {
            atd: stageDates.shipped ? dayAsMoment(stageDates.shipped) : null,
          }),
          ...(dayChanged('docs_sent') && {
            deliveredAt: stageDates.docs_sent ? dayAsMoment(stageDates.docs_sent) : null,
          }),
          updatedAt: new Date(),
        })
        .where(eq(logisticsShipments.id, shipmentId));

      if (mode?.bonded) {
        await tx
          .insert(logisticsMovementBonds)
          .values({
            shipmentId,
            currency: input.invoiceCurrency ?? current.job.invoiceCurrency,
          })
          .onConflictDoNothing({ target: logisticsMovementBonds.shipmentId });
      }

      if (stageChanged) {
        await tx.insert(logisticsShipmentActivityLogs).values({
          shipmentId,
          userId: user.id,
          action: 'status_changed',
          previousStatus: current.status,
          newStatus: stage.status,
          notes: `${stageLabel(current.job.stage)} → ${stage.label}`,
        });
      }

      if (editedDay) {
        await tx.insert(logisticsShipmentActivityLogs).values({
          shipmentId,
          userId: user.id,
          action: 'updated',
          notes: editedDay.date
            ? `${stageLabel(editedDay.stage)} dated ${dayLabel(editedDay.date)}`
            : `${stageLabel(editedDay.stage)} date cleared`,
        });
      }
    });

    // Tell #logistics when a job ships or its documents go; never blocks the update
    if (stageChanged && (stage.key === 'shipped' || stage.key === 'docs_sent')) {
      queueLogisticsSlack(
        exportStageMessage(
          {
            shipmentId,
            jobNumber: current.job.jobNumber,
            clientName: input.clientName ?? current.job.clientName,
            originCity: input.originCity !== undefined ? input.originCity : current.originCity,
            destinationCity: input.destinationCity !== undefined ? input.destinationCity : current.destinationCity,
            carrierName: input.carrierName !== undefined ? input.carrierName : current.carrierName,
            awbNumber: input.awbNumber !== undefined ? input.awbNumber : current.awbNumber,
            blNumber: input.blNumber !== undefined ? input.blNumber : current.blNumber,
          },
          stage.key,
        ),
      );
    }

    return { ok: true };
  });

export default adminUpdateExportJob;
