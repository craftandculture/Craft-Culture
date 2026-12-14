import { createAnthropic } from '@ai-sdk/anthropic';
import { TRPCError } from '@trpc/server';
import { generateObject, jsonSchema } from 'ai';
import pdfParse from 'pdf-parse';
import { z } from 'zod';

import { adminProcedure } from '@/lib/trpc/procedures';
import logger from '@/utils/logger';

import extractDocumentSchema from '../schemas/extractDocumentSchema';
import readExtractedDocument from '../utils/readExtractedDocument';

/**
 * Schema for extracted logistics document data
 */
const extractedLogisticsDataSchema = z.object({
  // Document metadata
  documentType: z.string().optional().describe('Detected document type'),
  documentNumber: z.string().optional().describe('Document number or reference'),
  documentDate: z.string().optional().describe('Document date in ISO format'),

  // Freight invoice fields
  vendor: z.string().optional().describe('Vendor/forwarder name'),
  vendorAddress: z.string().optional().describe('Vendor address'),
  totalAmount: z.number().optional().describe('Total invoice amount'),
  currency: z.string().optional().describe('Currency code (USD, EUR, AED, etc.)'),
  paymentTerms: z.string().optional().describe('Payment terms'),
  dueDate: z.string().optional().describe('Payment due date'),

  // BOL/AWB fields
  bolNumber: z.string().optional().describe('Bill of Lading number'),
  awbNumber: z.string().optional().describe('Airway Bill number'),
  vesselName: z.string().optional().describe('Vessel/ship name'),
  voyageNumber: z.string().optional().describe('Voyage number'),
  flightNumber: z.string().optional().describe('Flight number'),
  containerNumber: z.string().optional().describe('Container number'),

  // Route information
  shipper: z.string().optional().describe('Shipper name'),
  shipperAddress: z.string().optional().describe('Shipper address'),
  consignee: z.string().optional().describe('Consignee name'),
  consigneeAddress: z.string().optional().describe('Consignee address'),
  portOfLoading: z.string().optional().describe('Port/airport of loading'),
  portOfDischarge: z.string().optional().describe('Port/airport of discharge'),
  placeOfDelivery: z.string().optional().describe('Final place of delivery'),

  // Dates
  shipmentDate: z.string().optional().describe('Shipment/departure date'),
  arrivalDate: z.string().optional().describe('Estimated or actual arrival date'),

  // Cargo details
  totalWeight: z.number().optional().describe('Total gross weight in kg'),
  totalVolume: z.number().optional().describe('Total volume in m³'),
  totalCases: z.number().optional().describe('Total number of cases/cartons'),
  totalPallets: z.number().optional().describe('Total number of pallets'),

  // Line items (for invoices, packing lists)
  lineItems: z
    .array(
      z.object({
        description: z.string().optional().describe('Item description'),
        productName: z.string().optional().describe('Product name'),
        lwin: z.string().optional().describe('LWIN-18 code from a "Product Code" or "SKU" column. Exactly 18 digits, like "100604520190600750". Leave EMPTY unless the value is 18 digits — an invoice number or account reference repeated down the page is not a product code.'),
        producer: z.string().optional().describe('Producer/winery name (e.g., "Chateau Angelus", "Domaine de la Romanee-Conti")'),
        vintage: z.number().optional().describe('Vintage year from "Vintage" column (e.g., 2015, 2018, 2021)'),
        bottleSize: z.string().optional().describe('Bottle size in ml. Parse from "Size" column: "6x75cl"→"750ml", "12x75cl"→"750ml", "1x150cl"→"1500ml", "3x75cl"→"750ml"'),
        bottlesPerCase: z.number().optional().describe('Bottles per case from "Size" column. Parse: "6x75cl"→6, "12x75cl"→12, "3x75cl"→3, "1x150cl"→1'),
        alcoholPercent: z.number().optional().describe('Alcohol % from "ABV %" column (e.g., 12.5, 14.0, 14.5)'),
        region: z.string().optional().describe('Wine region/appellation extracted from product name (e.g., "Saint-Emilion Grand Cru", "Margaux", "Pomerol")'),
        hsCode: z.string().optional().describe('HS/Commodity code from "Commodity Code" column. Extract ALL digits exactly (e.g., "2204214290", "2204214210")'),
        bottles: z
          .number()
          .optional()
          .describe(
            'Number of BOTTLES, when the document counts in bottles. A column headed "Product Quantity", "Bottles" or "Units" alongside a per-bottle price is a bottle count. Where a Quantity heading is split into two sub-columns "cs" and "bt", read the figure under "bt" here. Every row has a figure in exactly one of the two: never fill both from the same row, and never move a "bt" figure into cases — three bottles of a twelve-pack is three bottles, not three cases.',
          ),
        productSizeL: z
          .number()
          .optional()
          .describe(
            'Size of ONE bottle in litres, from a "ProductSize (L)" or "Size" column (0.75, 1.5, 3).',
          ),
        totalSizeL: z
          .number()
          .optional()
          .describe(
            'Total litres for the LINE, from a "Total Size (L)" column. Do not compute it — only report it if the document prints it.',
          ),
        cases: z
          .number()
          .optional()
          .describe(
            'Number of CASES, only when the document actually states cases (a "Qty" column beside a size like "6x75cl"). If the document never mentions cases, leave this empty rather than inferring one. Where a Quantity heading is split into two sub-columns "cs" and "bt", read ONLY the figure under "cs" — a row with a figure under "bt" and nothing under "cs" has no cases at all and this must be left empty.',
          ),
        caseMix: z
          .string()
          .optional()
          .describe(
            'Only when one row packs the wine in more than one case size, the breakdown exactly as printed, e.g. "7x6 + 1x3" or "3x6 + 1x2" (often in a "Bts per cases" column). Leave EMPTY for an ordinary single pack such as "6". When filled, cases is the total number of boxes on the row and bottles the total bottles.',
          ),
        weight: z.number().optional().describe('Weight in kg'),
        volume: z.number().optional().describe('Volume in m³'),
        unitPrice: z
          .number()
          .optional()
          .describe(
            'Unit price exactly as printed, in the document\'s own currency, per BOTTLE where the document prices per bottle. Never convert it.',
          ),
        total: z
          .number()
          .optional()
          .describe(
            'Line total exactly as printed, in the document\'s own currency. Never convert it. This is the most important price field: it is unambiguous where a unit price is not.',
          ),
        unitPriceBasis: z
          .enum(['bottle', 'case'])
          .optional()
          .describe(
            'Whether unitPrice is per bottle or per case. Read the column heading: "Price/Case" or "Per Case" means case; "Price/Bottle" or "Unit Price" usually means bottle. Say which rather than guessing a value.',
          ),
        countryOfOrigin: z.string().optional().describe('Country from "Origin" column (e.g., "France", "Italy", "Spain")'),
      }),
    )
    .optional()
    .describe('Line items from the document'),

  // Cost breakdown (for freight invoices)
  costBreakdown: z
    .array(
      z.object({
        category: z.string().optional().describe('Cost category (freight, handling, customs, etc.)'),
        description: z.string().optional().describe('Description of charge'),
        amount: z.number().optional().describe('Amount'),
        currency: z.string().optional().describe('Currency if different from main'),
      }),
    )
    .optional()
    .describe('Cost breakdown from freight invoice'),

  // Additional notes
  notes: z.string().optional().describe('Any additional notes or remarks'),
  specialInstructions: z.string().optional().describe('Special handling instructions'),
});

/*
  The schema has far more optional fields than Anthropic's strict structured
  output allows (24), so it is sent as a plain JSON tool, as it was before the
  SDK upgrade of 15 Oct made strict output the default.
*/
const jsonToolOutput = { anthropic: { structuredOutputMode: 'jsonTool' as const } };

/*
  The model is shown the schema but not held to it: one value out of shape
  (a vintage of "NV", "1.852,50" as text, a null) failed the whole document.
  readExtractedDocument checks the answer afterwards, field by field.
*/
const { $schema: _draft, ...extractionJsonSchema } = z.toJSONSchema(extractedLogisticsDataSchema, { io: 'input' });
const modelSchema = jsonSchema<unknown>(extractionJsonSchema as Parameters<typeof jsonSchema>[0]);

const readModelAnswer = (raw: unknown) => {
  const { data, dropped } = readExtractedDocument(raw, extractedLogisticsDataSchema);
  if (dropped.length > 0) logger.warn('[LogisticsDocumentExtraction] Fields left empty:', { dropped });
  if (!data) throw new Error('The answer could not be read as an extraction');
  return data;
};

/**
 * Get the appropriate system prompt based on document type
 */
/**
 * Get document-type-specific extraction prompt for the user message
 */
const getExtractionPrompt = (documentType: string) => {
  if (documentType === 'packing_list') {
    return `TRANSCRIBE this WINE PACKING LIST document.

CRITICAL COLUMN MAPPING FOR PACKING LISTS:
| Column Name | Maps To | Description |
|-------------|---------|-------------|
| "Number of cases" or "Qty" | cases | NUMBER OF CASES - put this in 'cases' field |
| "CASES" or "Pack Type" | bottlesPerCase | Parse "cases of 12 bottles" → 12 |
| "Number of bottles" | quantity (for verification) | Total bottles = cases × bottlesPerCase |
| Product/Description | productName | Full wine name |
| Vintage | vintage | 4-digit year |

PARSING PACK TYPE - CRITICAL:
- "cases of 12 bottles" → bottlesPerCase: 12, bottleSize: "750ml"
- "cases of 6 bottles" → bottlesPerCase: 6, bottleSize: "750ml"
- "wb × 12 bottles" or "wooden box 12" → bottlesPerCase: 12, bottleSize: "750ml"
- "wb × 6 bottles" or "wooden box 6" → bottlesPerCase: 6, bottleSize: "750ml"
- "3 wb × 12 bottles" means 3 cases with 12 bottles each → cases: 3, bottlesPerCase: 12

VALIDATION - Use both values for cross-checking:
1. Read "Number of cases" → put in 'cases' field
2. Read "CASES" column → parse to get 'bottlesPerCase'
3. Read "Number of bottles" → put in 'quantity' field for verification
4. Verify: cases × bottlesPerCase should equal quantity (Number of bottles)

EXAMPLE:
Row: Product="Château Fontenil 2005", Number of cases=3, CASES="wb × 12 bottles", Number of bottles=36
Verification: 3 × 12 = 36 ✓
Result: cases=3, bottlesPerCase=12, bottleSize="750ml", quantity=36, productName="Château Fontenil 2005", vintage=2005

MIXED PACKS - one row, more than one case size:
- A "Bts per cases" or pack cell reading "7x6 + 1x3" means 7 cases of 6 plus 1 case of 3 for that ONE wine.
- Copy that text exactly into caseMix. Put the total boxes (8) in cases and the total bottles (45) in bottles.
- Leave caseMix empty when the cell is a single number such as "6".

Also look for document totals like "Total: 80 CASES" or "504 bottles" for verification.
Extract EVERY line item. Copy product names exactly as written.`;
  }

  // Default: Commercial invoice format
  return `TRANSCRIBE this WINE COMMERCIAL INVOICE document.

COLUMN MAPPING FOR WINE INVOICES - CRITICAL:
| Column | Maps to | Description |
|--------|---------|-------------|
| Qty | cases | NUMBER OF CASES (NOT bottles!) |
| Quantity: cs / bt | cases / bottles | A SPLIT column. The figure under "cs" is cases, the figure under "bt" is bottles. Each row uses one or the other, never both. A row reading "3" under bt with 12x75cl is THREE BOTTLES out of a twelve-pack — not three cases, not thirty-six bottles. |
| Size | bottlesPerCase + bottleSize | Parse "6x75cl" → bottlesPerCase:6, bottleSize:"750ml" |
| ABV % | alcoholPercent | Alcohol percentage |
| Origin | countryOfOrigin | Country (France, Italy, Spain, etc.) |
| Description of Goods | productName + producer + region | Full wine name |
| Product Code | lwin | LWIN-18 code (18-digit SKU like "100604520190600750") |
| Vintage | vintage | 4-digit year |
| Unit Price USD | unitPrice | The unit price as printed — set unitPriceBasis to say whether it is per case or per bottle |
| Price/Case | unitPrice | Per CASE — set unitPriceBasis to "case" |
| Total Price | total | The line total, the one price that needs no interpretation |
| Total Price USD | total | Line total |
| Commodity Code | hsCode | HS tariff code (10 digits like "2204214290") |

PARSING SIZE COLUMN - VERY IMPORTANT:
- "6x75cl" → bottlesPerCase: 6, bottleSize: "750ml"
- "12x75cl" → bottlesPerCase: 12, bottleSize: "750ml"
- "3x75cl" → bottlesPerCase: 3, bottleSize: "750ml"
- "1x150cl" → bottlesPerCase: 1, bottleSize: "1500ml"

CRITICAL RULE: The "Qty" column shows NUMBER OF CASES!
- If Qty=1 and Size="6x75cl", this means 1 CASE containing 6 bottles
- Do NOT put "6" in cases just because the Size says "6x75cl"
- The "6" in "6x75cl" goes into bottlesPerCase, NOT cases

Extract EVERY line item. Copy product names exactly as written.

SUPPLIER LAYOUTS THAT BREAK THE TABLE ABOVE:

1. QUANTITY IN BOTTLES (e.g. RareWine Trading). Columns "Quantity | Unit of Measure | Unit Price | VAT Identifier | Amount",
   where Unit of Measure is a bottle size such as "750ml" or "1500ml", and the pack is printed under the wine name
   as "OC 6", "OWC 12", "OWC 1" (OC = original carton, OWC = original wooden case).
   - Quantity is BOTTLES here: put it in bottles and leave cases EMPTY. "240 750ml" with "OC 6" is 240 bottles, not 240 cases.
   - bottlesPerCase is the number after OC/OWC; bottleSize is the Unit of Measure.
   - unitPrice is per bottle (unitPriceBasis "bottle").
   - Lines under the name such as "Export", "Recondition", "Banded", "US Label", "Polish Backlabel" are notes, not products.

2. DISCOUNT COLUMN. A small figure between the unit price and the VAT code (e.g. "5" under no heading, or "Rabat %") is a
   discount percentage. Record unitPrice as printed and total as the printed line Amount (already after discount).
   Never recompute total from quantity × price.

3. NUMBERS. Write every number as a plain JSON number. European invoices print 1.852,50 (= 1852.50) and 12,5 (= 12.5).

4. NON-VINTAGE. "NV" means no vintage: leave vintage empty, keep "NV" in productName.

5. DANISH HEADINGS. Beskrivelse = Description, Antal = Quantity, Enhed = Unit of Measure, Enhedspris = Unit Price,
   Moms-id = VAT Identifier, Beløb = Amount, Varekode = Commodity Code, Oprindelsesland = Country of Origin,
   I alt = Total, Shippingfaktura = Shipping Invoice.

6. SEVERAL INVOICES IN ONE FILE. Extract EVERY line of EVERY invoice in the file, in order. Put all the invoice numbers in
   documentNumber joined with " + " (e.g. "375201 + 377701"), and totalAmount as the sum of the invoices' printed totals.
   The sender's address, bank details and payment terms repeat on every page: ignore them.`;
};

const getSystemPrompt = (documentType: string) => {
  const baseInstructions = `You are a precise OCR system that extracts structured data from logistics documents.

ABSOLUTE RULES - VIOLATION IS UNACCEPTABLE:

1. TRANSCRIBE ONLY - You are a transcription tool. Copy text EXACTLY as it appears character-by-character.

2. ZERO INVENTION - NEVER generate, guess, or invent ANY data. If you cannot read something, leave that field EMPTY. Do NOT make up products, quantities, or codes that don't exist in the document.

3. NO FAMOUS BRANDS - You are FORBIDDEN from outputting well-known brand names (Moet, Veuve Clicquot, Dom Perignon, Krug, etc.) unless those EXACT words appear in the document.

4. PRODUCT NAME RULE - Copy the FULL product description exactly as written.

5. VERIFY YOUR OUTPUT - Before returning EACH item, confirm it EXISTS in the document. If you cannot find it, DO NOT INCLUDE IT. Ghost/phantom entries are unacceptable.

6. NUMBERS - Only use numbers you can clearly see. Do not calculate or estimate.

7. DATES - Use ISO 8601 format (YYYY-MM-DD). Only use dates visible in the document.

8. HS/COMMODITY CODES - CRITICAL:
   - Each row has its OWN commodity code in the rightmost column
   - Codes vary by product: 22042109, 22042132, 22041000, 22042142, 22042198, etc.
   - Read what the document says. It is normalised to our own list after import,
     so do not round it or substitute a heading yourself.
   - DO NOT default everything to 22042100 - that is INCORRECT
   - Read each code digit-by-digit from the document
   - If you cannot read a code, leave it EMPTY (do not guess 22042100)

9. COMPLETENESS - Extract ALL rows from the document. Count them. If the document shows 50 items, you must return 50 items.

10. NO HALLUCINATION - Every single item you return MUST exist in the source document. Do not invent products.

You are a TRANSCRIPTION tool, not a creative writer. Extract ONLY what exists in the document.`;

  const typeSpecificInstructions: Record<string, string> = {
    freight_invoice: `Focus on extracting:
- Vendor/forwarder details
- Invoice number and date
- All cost line items (freight, handling, customs, insurance, etc.)
- Total amount and currency
- Payment terms`,
    packing_list: `Focus on extracting WINE PACKING LIST data:

CRITICAL COLUMN MAPPING FOR PACKING LISTS:
| Column Name | Maps To | Description |
|-------------|---------|-------------|
| "Number of cases" or "Qty" or "Cases" | cases | NUMBER OF CASES - THIS IS WHAT YOU PUT IN 'cases' |
| "CASES" or "Pack" or "Type" | bottlesPerCase | Parse "cases of 12 bottles" → bottlesPerCase: 12 |
| "Number of bottles" or "Bottles" | VERIFICATION ONLY | Do NOT put this in 'cases'! |
| Description/Product | productName | Full product name |
| Vintage | vintage | 4-digit year |

PARSING PACK TYPE COLUMN:
- "cases of 12 bottles" → bottlesPerCase: 12
- "cases of 6 bottles" → bottlesPerCase: 6
- "wooden box 12" or "wb × 12 bottles" → bottlesPerCase: 12
- "wooden box 6" or "wb × 6 bottles" → bottlesPerCase: 6
- "3 wb × 12 bottles" means 3 cases, each with 12 bottles → cases: 3, bottlesPerCase: 12

CRITICAL: "Number of bottles" is the TOTAL bottle count (cases × bottlesPerCase).
DO NOT use "Number of bottles" for the 'cases' field!
ALWAYS use "Number of cases" for the 'cases' field!

EXAMPLE ROW FROM PACKING LIST:
Product: "Château Fontenil 2005", Number of cases: 3, CASES: "wb × 12 bottles", Number of bottles: 36
Result: cases: 3, bottlesPerCase: 12, productName: "Château Fontenil 2005", vintage: 2005

Also extract:
- Total cases from document summary (look for "Total cases: X" or "80 CASES")
- Total bottles from document summary (for verification)
- Shipper and consignee details
- HS codes and country of origin
- Weights and dimensions if present`,
    bill_of_lading: `Focus on extracting:
- BOL number
- Vessel name and voyage number
- Container number(s)
- Port of loading and discharge
- Shipper and consignee
- Cargo description and quantities`,
    airway_bill: `Focus on extracting:
- AWB number
- Flight number(s)
- Airport of origin and destination
- Shipper and consignee
- Cargo weight and dimensions`,
    commercial_invoice: `Focus on extracting wine commercial invoice data:

COLUMN MAPPING - CRITICAL:
- "Qty" column → cases (NUMBER OF CASES, not bottles!)
- "Size" column (e.g., "6x75cl") → parse into bottlesPerCase (6) and bottleSize ("750ml")
- "Product Code" column → lwin (this is the LWIN-18 SKU code!)
- "ABV %" column → alcoholPercent
- "Origin" column → countryOfOrigin
- "Vintage" column → vintage
- "Commodity Code" column → hsCode
- "Unit Price USD" column → unitPrice
- "Price/Case" or "Per Case" column → unitPrice, with unitPriceBasis = "case"
- "Total Price" or "Amount" column → total (always capture this; it is what the
  per-bottle cost is worked out from)
- A "Quantity" heading split into "cs" and "bt" sub-columns → cs to cases, bt to
  bottles. Check which sub-column each figure sits under before assigning it:
  putting a bottle count into cases multiplies the line by the pack size, and
  every downstream figure — bottles received, cost per bottle, landed cost — is
  then wrong by that factor.
- "Total Price USD" column → total

PARSING "Size" COLUMN - EXAMPLES:
- "6x75cl" → bottlesPerCase: 6, bottleSize: "750ml"
- "12x75cl" → bottlesPerCase: 12, bottleSize: "750ml"
- "3x75cl" → bottlesPerCase: 3, bottleSize: "750ml"
- "1x150cl" → bottlesPerCase: 1, bottleSize: "1500ml"

CRITICAL: The "Qty" column shows NUMBER OF CASES. If Qty=1 and Size=6x75cl, that means 1 case containing 6 bottles.`,
    customs_document: `Focus on extracting:
- Declaration number
- HS codes and tariff classifications
- Country of origin for all items
- Declared values
- Any duty/tax amounts`,
    general: `Extract all relevant logistics information you can identify from the document.`,
  };

  return `${baseInstructions}\n\n${typeSpecificInstructions[documentType] || typeSpecificInstructions.general}`;
};

/**
 * Extract structured data from a logistics document
 *
 * Uses Claude to extract data from freight invoices, packing lists, BOLs, AWBs, etc.
 * Supports both image files (PNG, JPG) and PDF documents.
 * Returns extracted data immediately for display and export.
 */
const adminExtractDocument = adminProcedure.input(extractDocumentSchema).mutation(async ({ input }) => {
  const { file: rawFile, fileType, documentType } = input;

  // Strip data URL prefix if present (e.g., "data:application/pdf;base64,")
  // The AI SDK expects raw base64, not a data URL
  const file = rawFile.includes(',') ? rawFile.split(',')[1] ?? rawFile : rawFile;

  const anthropicKey = process.env.ANTHROPIC_API_KEY;

  logger.info('[LogisticsDocumentExtraction] Starting extraction:', {
    hasKey: !!anthropicKey,
    documentType,
    fileType,
  });

  if (!anthropicKey) {
    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'AI extraction is not configured. ANTHROPIC_API_KEY environment variable is not set.',
    });
  }

  const anthropic = createAnthropic({
    apiKey: anthropicKey,
  });

  const systemPrompt = getSystemPrompt(documentType);

  try {
    let extractedData: z.infer<typeof extractedLogisticsDataSchema>;

    const extractionPrompt = getExtractionPrompt(documentType);

    if (fileType.startsWith('image/')) {
      const messages = [
        {
          role: 'user' as const,
          content: [
            {
              type: 'text' as const,
              text: extractionPrompt,
            },
            {
              type: 'image' as const,
              image: file,
            },
          ],
        },
      ];

      const result = await generateObject({
        model: anthropic('claude-sonnet-4-6'),
        schema: modelSchema,
        providerOptions: jsonToolOutput,
        system: systemPrompt,
        maxOutputTokens: 64000,
        messages,
      });

      extractedData = readModelAnswer(result.object);
    } else if (fileType === 'application/pdf') {
      // Try to extract text from PDF using pdf-parse first (works for digital PDFs)
      const pdfBuffer = Buffer.from(file, 'base64');
      let pdfText = '';

      try {
        const pdfData = await pdfParse(pdfBuffer);
        pdfText = pdfData.text;

        logger.info('[LogisticsDocumentExtraction] PDF text extracted:', {
          pages: pdfData.numpages,
          textLength: pdfText.length,
        });
      } catch (parseError) {
        logger.warn('[LogisticsDocumentExtraction] pdf-parse failed, will try direct PDF processing:', {
          error: parseError instanceof Error ? parseError.message : 'Unknown error',
        });
      }

      // If we got meaningful text, use text-based extraction
      if (pdfText && pdfText.trim().length >= 500) {
        const result = await generateObject({
          model: anthropic('claude-sonnet-4-6'),
          schema: modelSchema,
          providerOptions: jsonToolOutput,
          system: systemPrompt,
          maxOutputTokens: 64000,
          prompt: `${extractionPrompt}

--- DOCUMENT TEXT ---
${pdfText}
--- END DOCUMENT ---`,
        });

        extractedData = readModelAnswer(result.object);
      } else {
        // For scanned PDFs or PDFs with minimal text, use Claude's vision capability
        // Claude can process PDFs directly as images
        logger.info('[LogisticsDocumentExtraction] PDF has minimal text, using vision-based extraction', {
          textLength: pdfText?.length ?? 0,
        });

        const messages = [
          {
            role: 'user' as const,
            content: [
              {
                type: 'text' as const,
                text: extractionPrompt,
              },
              {
                type: 'file' as const,
                data: file,
                mediaType: 'application/pdf' as const,
              },
            ],
          },
        ];

        const result = await generateObject({
          model: anthropic('claude-sonnet-4-6'),
          schema: modelSchema,
          providerOptions: jsonToolOutput,
          system: systemPrompt,
          maxOutputTokens: 64000,
          messages,
        });

        extractedData = readModelAnswer(result.object);
      }
    } else {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Unsupported file type: ${fileType}`,
      });
    }

    logger.info('[LogisticsDocumentExtraction] Extraction complete:', {
      documentType: extractedData.documentType,
      hasLineItems: !!extractedData.lineItems?.length,
      hasCostBreakdown: !!extractedData.costBreakdown?.length,
    });

    return {
      success: true,
      data: extractedData,
    };
  } catch (error) {
    logger.error('[LogisticsDocumentExtraction] Extraction failed:', {
      error: error instanceof Error ? error.message : 'Unknown error',
      documentType,
    });

    if (error instanceof TRPCError) {
      throw error;
    }

    throw new TRPCError({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Failed to read the document. Try again, or enter the details by hand.',
    });
  }
});

export default adminExtractDocument;
