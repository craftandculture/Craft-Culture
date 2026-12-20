import USD_TO_AED from '@/lib/currency/usdToAed';

/**
 * Shared constants for the sales-quote renderer.
 *
 * Kept in step with cc-marketing-site/quote-builder/build_quote.py so the
 * Python builder and this renderer produce identical markup.
 */

/**
 * Rate used to derive AED when a line carries no sheet-native AED price.
 *
 * The app's one dirham peg, not a copy of it, so a quote converts at the same
 * rate as every other screen.
 */
export const AED_PER_USD = USD_TO_AED;

/** The Bottle Store's onward UAE price column, standard on every TBS quote */
export const TBS_EXTRA_COL = { label: 'TBS UAE × 1.18', multiplier: 1.18 };

/** Starts the publish refusal the builder answers by asking for a reason */
export const BELOW_COST_PREFIX = 'Below cost:';

/**
 * Option keys the server writes (publishing, the client page, the pipeline).
 * The builder has no fields for them, so a save keeps the stored values.
 */
export const SERVER_OPTION_KEYS = [
  'belowCost',
  'sentAt',
  'viewedAt',
  'firstViewedAt',
  'viewCount',
  'acceptance',
  'lost',
  'zohoDraft',
] as const;

/** Days a new quote stays valid unless the builder changes it */
export const DEFAULT_VALID_DAYS = 14;

/** Pseudo-region always rendered as the last section of a quote. */
export const INBOUND = 'Inbound — In Transit';

/** Default section order; regions not listed fall to the end, alphabetically. */
export const DEFAULT_REGION_ORDER = [
  'Bordeaux',
  'Burgundy',
  'Rhône Valley',
  'Champagne',
  'Tuscany',
  'Spain',
  'Chile',
  'Australia',
  'Napa Valley',
  INBOUND,
];

/** Inline bottle glyph for the large-format chip. */
export const MAGNUM_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M9.5 2h5M10.5 2v3.8c0 .6-.25 1.15-.7 1.55L8.2 8.7C7.45 9.4 7 10.4 7 11.45V20a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-8.55c0-1.05-.45-2.05-1.2-2.75L14.2 7.35c-.45-.4-.7-.95-.7-1.55V2"/></svg>';

/** Inline glyph shown beside a line note. */
export const NOTE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 12a9 9 0 1 0 9-9 9 9 0 0 0-6.36 2.64L3 8"/><path d="M3 3v5h5"/></svg>';
