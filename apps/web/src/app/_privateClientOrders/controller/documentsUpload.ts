import { tasks } from '@trigger.dev/sdk/v3';
import { TRPCError } from '@trpc/server';
import { and, eq } from 'drizzle-orm';
import { fileTypeFromBuffer } from 'file-type';


import db from '@/database/client';
import { privateClientOrderActivityLogs, privateClientOrderDocuments } from '@/database/schema';
import { deleteStoredFile, putPrivateFile } from '@/lib/blob/privateFiles';
import { approvedProcedure } from '@/lib/trpc/procedures';
import { extractDocumentJob } from '@/trigger/jobs/extract-document/extractDocumentJob';
import logger from '@/utils/logger';

import uploadDocumentSchema from '../schemas/uploadDocumentSchema';
import { REPLACEABLE_DOCUMENT_TYPES, UPLOADABLE_DOCUMENT_TYPES } from '../utils/documentAccess';
import resolveOrderParty from '../utils/resolveOrderParty';

const ALLOWED_DOCUMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
];

/**
 * Upload a document to a private client order
 *
 * Stores the file in Vercel Blob and creates a database record.
 * Supports partner invoices, C&C invoices, distributor invoices, and payment proofs.
 */
const documentsUpload = approvedProcedure.input(uploadDocumentSchema).mutation(async ({ input, ctx }) => {
  const { orderId, documentType, file, filename, replacesDocumentId } = input;
  const { user } = ctx;

  // Check if Blob token is configured
  if (!process.env.BLOB_PRIVATE_READ_WRITE_TOKEN) {
    logger.error('BLOB_PRIVATE_READ_WRITE_TOKEN environment variable is not set');
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'File storage is not configured. Please contact support.',
    });
  }

  // Verify order exists and user has access
  const order = await db.query.privateClientOrders.findFirst({
    where: { id: orderId },
  });

  if (!order) {
    throw new TRPCError({
      code: 'NOT_FOUND',
      message: 'Order not found',
    });
  }

  // C&C staff, the partner who placed it, or its distributor (not view-only)
  const { party, canWrite } = await resolveOrderParty(user, order);

  if (!party) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'You do not have access to this order',
    });
  }

  if (!canWrite) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'You have view-only access to this account. Ask its owner to change your access.',
    });
  }

  // Each party adds only its own kinds of document
  if (!UPLOADABLE_DOCUMENT_TYPES[party].includes(documentType)) {
    throw new TRPCError({
      code: 'FORBIDDEN',
      message: 'This kind of document is added by another party to the order',
    });
  }

  // Swapping a document for a corrected copy (e.g. the wrong invoice attached)
  const replaced = replacesDocumentId
    ? await db.query.privateClientOrderDocuments.findFirst({
        where: { id: replacesDocumentId },
      })
    : null;

  if (replacesDocumentId) {
    if (!replaced || replaced.orderId !== orderId || replaced.documentType !== documentType) {
      throw new TRPCError({
        code: 'NOT_FOUND',
        message: 'The document being replaced is no longer on this order. Refresh and try again.',
      });
    }

    if (!REPLACEABLE_DOCUMENT_TYPES[party].includes(documentType)) {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'This document can only be replaced by Craft & Culture',
      });
    }

    if (order.status === 'cancelled') {
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: 'This order is cancelled, so its documents can no longer be changed',
      });
    }
  }

  try {
    // Extract base64 data from data URL
    const base64Data = file.split(',')[1];
    if (!base64Data) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Invalid file format',
      });
    }

    // Convert base64 to buffer
    const buffer = Buffer.from(base64Data, 'base64');

    // Validate actual file content type
    const detectedType = await fileTypeFromBuffer(buffer);
    if (!detectedType || !ALLOWED_DOCUMENT_TYPES.includes(detectedType.mime)) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'Invalid file type. Allowed: PDF, JPEG, PNG, GIF, WebP',
      });
    }

    // Validate file size (max 10MB)
    const maxSizeBytes = 10 * 1024 * 1024;
    if (buffer.length > maxSizeBytes) {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'File size must be less than 10MB',
      });
    }

    // Generate unique filename
    const timestamp = Date.now();
    const sanitizedFilename = filename.replace(/[^a-zA-Z0-9.-]/g, '_');
    const blobFilename = `private-orders/${orderId}/${documentType}/${timestamp}-${sanitizedFilename}`;

    // Upload to Vercel Blob using detected content type
    // Private store: opened only through /api/files after a login check
      const blob = await putPrivateFile(blobFilename, buffer, detectedType.mime);

    // Create database record
    const documents = await db
      .insert(privateClientOrderDocuments)
      .values({
        orderId,
        documentType,
        fileUrl: blob.url,
        fileName: filename,
        fileSize: buffer.length,
        mimeType: detectedType.mime,
        uploadedBy: user.id,
        extractionStatus: 'pending',
      })
      .returning();

    const document = documents[0];
    if (!document) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to create document record',
      });
    }

    // The new copy is on the order, so the old one can come out
    if (replaced) {
      await db
        .delete(privateClientOrderDocuments)
        .where(
          and(
            eq(privateClientOrderDocuments.id, replaced.id),
            eq(privateClientOrderDocuments.orderId, orderId),
          ),
        );

      await db.insert(privateClientOrderActivityLogs).values({
        orderId,
        userId: user.id,
        partnerId: order.partnerId,
        action: 'document_replaced',
        notes: `${party === 'staff' ? 'C&C' : 'Distributor'} replaced ${documentType.replace(/_/g, ' ')}: ${replaced.fileName} → ${filename}`,
        metadata: {
          documentType,
          replacedDocumentId: replaced.id,
          replacedFileName: replaced.fileName,
          replacedUploadedAt: replaced.uploadedAt.toISOString(),
          newDocumentId: document.id,
        },
      });

      try {
        if (replaced.fileUrl) await deleteStoredFile(replaced.fileUrl);
      } catch (blobError) {
        // The record is gone; a leftover file is harmless
        logger.error('Failed to delete replaced document file:', {
          documentId: replaced.id,
          error: blobError instanceof Error ? blobError.message : 'Unknown error',
        });
      }
    }

    // Trigger AI extraction in background
    try {
      await tasks.trigger<typeof extractDocumentJob>('extract-document', {
        documentId: document.id,
      });
    } catch (extractionError) {
      // Log but don't fail the upload if extraction trigger fails
      logger.error('Failed to trigger document extraction:', {
        documentId: document.id,
        error: extractionError instanceof Error ? extractionError.message : 'Unknown error',
      });
    }

    return document;
  } catch (error) {
    if (error instanceof TRPCError) {
      throw error;
    }

    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to upload document. Please try again.',
    });
  }
});

export default documentsUpload;
