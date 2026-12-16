import { createOpenAI } from '@ai-sdk/openai';
import { TRPCError } from '@trpc/server';
import { type CoreMessage, generateObject } from 'ai';
import pdfParse from 'pdf-parse';
import { z } from 'zod';

import rateLimitStore from '@/lib/better-auth/rateLimitStore';
import { winePartnerProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

const extractInlineSchema = z.object({
  // About 4.5MB of file once decoded: the request body limit, stated here
  file: z.string().max(6_000_000, 'That file is too large').describe('Base64 encoded file data URL'),
  fileType: z.enum(['application/pdf', 'image/png', 'image/jpeg', 'image/jpg']),
});

/** Documents one login may have read per window */
const EXTRACT_MAX_PER_WINDOW = 20;

/** The window, in seconds */
const EXTRACT_WINDOW_SECONDS = 60 * 60;

/**
 * Schema for extracted invoice line items
 */
const extractedDataSchema = z.object({
  invoiceNumber: z.string().optional().describe('Invoice number or reference'),
  invoiceDate: z.string().optional().describe('Invoice date in ISO format'),
  currency: z.string().optional().describe('Currency code (e.g., GBP, USD, EUR)'),
  lineItems: z
    .array(
      z.object({
        productName: z.string().describe('Wine product name'),
        producer: z.string().optional().describe('Wine producer/winery name'),
        vintage: z.string().optional().describe('Vintage year'),
        region: z.string().optional().describe('Wine region'),
        quantity: z.number().describe('Number of cases'),
        unitPrice: z.number().optional().describe('Price per case'),
        total: z.number().optional().describe('Line item total'),
        caseConfig: z
          .number()
          .optional()
          .describe('Number of bottles per case (e.g., 6 from "6x75cl", 12 from "12x75cl")'),
        bottleSize: z
          .number()
          .optional()
          .describe('Bottle size in milliliters (e.g., 750 from "75cl", 1500 from "150cl")'),
      }),
    )
    .describe('Line items from the invoice'),
  totalAmount: z.number().optional().describe('Total invoice amount'),
});

/**
 * Extract structured data from a document inline (without saving)
 *
 * Uses GPT-4o to extract wine products from invoices and price lists.
 * Supports both image files (PNG, JPG) and PDF documents.
 * Returns extracted data immediately for form population.
 */
const documentsExtractInline = winePartnerProcedure.input(extractInlineSchema).mutation(async ({ input, ctx }) => {
  const { file: rawFile, fileType } = input;

  // Each call is a paid vision request: a per-login allowance, shared by every server
  const { allowed, retryAfter } = await rateLimitStore.consume(
    `user:${ctx.user.id}:pco-extract-inline`,
    { window: EXTRACT_WINDOW_SECONDS, max: EXTRACT_MAX_PER_WINDOW },
  );
  if (!allowed) {
    throw new TRPCError({
      code: 'TOO_MANY_REQUESTS',
      message: `Too many documents read in the last hour. Please try again in ${Math.ceil((retryAfter ?? 60) / 60)} minutes, or enter the lines by hand.`,
    });
  }

  // Strip data URL prefix if present (e.g., "data:application/pdf;base64,")
  // The AI SDK expects raw base64, not a data URL
  const file = rawFile.includes(',') ? rawFile.split(',')[1] ?? rawFile : rawFile;

  // Read OpenAI key at runtime - MUST be read here, not from a module-level import
  // because env vars may not be available during build/module initialization
  const openaiKey = process.env.OPENAI_API_KEY;

  // Whether the key is set, never any part of it
  logger.info('[DocumentExtraction] Runtime env check:', {
    hasKey: !!openaiKey,
    nodeEnv: process.env.NODE_ENV,
  });

  if (!openaiKey) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'AI extraction is not configured. OPENAI_API_KEY environment variable is not set.',
    });
  }

  // Create OpenAI client with explicit API key
  const openai = createOpenAI({
    apiKey: openaiKey,
  });

  try {
    let extractedData: z.infer<typeof extractedDataSchema>;

    const systemPrompt = `You are an expert at extracting structured data from wine invoices.
Extract all wine products from the invoice with their details.
For each line item, extract:
- productName: The full wine name (e.g., "Château Margaux 2018")
- producer: The winery or producer name
- vintage: The year (e.g., "2018")
- region: The wine region (e.g., "Bordeaux", "Burgundy")
- quantity: Number of cases ordered
- unitPrice: Price per case
- total: Line item total
- caseConfig: Number of bottles per case - IMPORTANT: Look for patterns like "6x75cl", "12x75cl", "6x750ml" in the product name or description. Extract the first number (e.g., 6 from "6x75cl", 12 from "12x75cl"). If not found, leave empty.
- bottleSize: Bottle size in milliliters - IMPORTANT: Look for patterns like "75cl", "750ml", "150cl", "1.5L" in the product name. Convert to ml (e.g., 75cl = 750ml, 150cl = 1500ml, 1.5L = 1500ml). If not found, leave empty.

For dates, use ISO 8601 format (YYYY-MM-DD).
For currency, use standard codes (GBP, USD, EUR, AED, etc.).
Be precise with numbers and amounts.`;

    if (fileType.startsWith('image/')) {
      // For images, use vision capabilities
      const messages: CoreMessage[] = [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Please extract all wine products from this invoice image. Focus on extracting each line item with product name, producer, vintage, quantity, and pricing.',
            },
            {
              type: 'image',
              image: file,
            },
          ],
        },
      ];

      const result = await generateObject({
        model: openai('gpt-4o'),
        schema: extractedDataSchema,
        system: systemPrompt,
        messages,
      });

      extractedData = result.object;
    } else if (fileType === 'application/pdf') {
      // Extract text from PDF using pdf-parse for reliable text extraction
      const pdfBuffer = Buffer.from(file, 'base64');
      const pdfData = await pdfParse(pdfBuffer);
      const pdfText = pdfData.text;

      logger.info('[DocumentExtraction] PDF text extracted:', {
        pages: pdfData.numpages,
        textLength: pdfText.length,
        textPreview: pdfText.substring(0, 500),
      });

      if (!pdfText || pdfText.trim().length < 50) {
        throw new TRPCError({
          code: 'BAD_REQUEST',
          message:
            'Could not extract text from PDF. The PDF may be scanned/image-based. Please try uploading a screenshot or image of the document instead.',
        });
      }

      // Use GPT-4o to structure the extracted text
      const result = await generateObject({
        model: openai('gpt-4o'),
        schema: extractedDataSchema,
        system: systemPrompt,
        prompt: `Please extract all wine products from this invoice document text. Focus on extracting each line item with product name, producer, vintage, quantity, and pricing.\n\n--- DOCUMENT TEXT ---\n${pdfText}\n--- END DOCUMENT ---`,
      });

      extractedData = result.object;
    } else {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Unsupported file type: ${fileType}`,
      });
    }

    return {
      success: true,
      data: extractedData,
    };
  } catch (error) {
    logger.error('Document extraction failed:', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });

    if (error instanceof TRPCError) {
      throw error;
    }

    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: `Failed to extract document: ${error instanceof Error ? error.message : 'Unknown error'}`,
    });
  }
});

export default documentsExtractInline;
