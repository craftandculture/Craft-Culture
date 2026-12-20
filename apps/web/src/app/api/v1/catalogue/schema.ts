import z from 'zod';

export const catalogueQuerySchema = z.object({
  feed: z.enum(['trade', 'retail', 'both']).optional().default('both'),
  category: z.enum(['Wine', 'Spirits', 'RTD']).optional(),
  ownerId: z.string().uuid().optional(),
  search: z.string().optional(),
  /**
   * 'available' (default) = landed stock in the UAE warehouse. 'inbound' =
   * bought and in transit, not yet received — carries an eta.
   */
  stock: z
    .enum(['available', 'inbound', 'all'])
    .optional()
    .default('available'),
});

export type CatalogueQuery = z.infer<typeof catalogueQuerySchema>;

/** A wine's colour as the feed gives it */
export type CatalogueColour =
  | 'red'
  | 'white'
  | 'rose'
  | 'sparkling'
  | 'fortified'
  | 'sweet';

export interface CatalogueResponseItem {
  lwin18: string;
  product: string;
  producer: string | null;
  vintage: number | null;
  region: string | null;
  /** Liv-ex sub-region (e.g. "Pauillac"), null where Liv-ex has none */
  subRegion: string | null;
  country: string | null;
  category: string | null;
  /** The Stock Explorer colour badge's colour; null where none is known */
  colour: CatalogueColour | null;
  owner: string | null;
  format: string;
  caseConfig: number;
  /** "bottle" for a single-bottle pack (caseConfig 1), else "case" */
  unit: 'case' | 'bottle';
  bottleSize: string | null;
  /** Sellable now, coming, or neither */
  status: 'available' | 'in_transit' | 'unavailable';
  availableCases: number;
  availableBottles: number;
  /** Bought and on its way, not yet received */
  inTransitBottles: number;
  /** Price for the requested feed (IB for trade, PC for retail) */
  pricePerBottle: number;
  pricePerCase: number;
  /** In-Bond B2B (trade) price. Trade feed only. */
  ib?: { perBottle: number; perCase: number };
  /** Private-Client (retail) price. Retail feed only, never to a partner. */
  pc?: { perBottle: number; perCase: number };
  /** Estimated arrival, ISO date — inbound stock only, null otherwise */
  eta?: string | null;
  /**
   * When the wine first came into the warehouse, ISO date: the earliest
   * receipt across the stock rows listed. Null for wine not yet received.
   */
  firstReceivedAt: string | null;
}

export interface CatalogueResponse {
  data: CatalogueResponseItem[];
  meta: { feed: string; stock: string; totalCount: number };
}
