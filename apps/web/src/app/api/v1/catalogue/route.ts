import { inArray } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import getCatalogueInboundRows from '@/app/_wms/data/getCatalogueInboundRows';
import getCatalogueRows from '@/app/_wms/data/getCatalogueRows';
import type { CatalogueRow } from '@/app/_wms/data/getCatalogueRows';
import getWineColours, { WINE_KEY_PATTERN } from '@/app/_wms/data/getWineColours';
import type { WineColour } from '@/app/_wms/utils/wineColour';
import wineKeyOf from '@/app/_wms/utils/wineKeyOf';
import db from '@/database/client';
import { lwinWines } from '@/database/schema';
import logger from '@/utils/logger';

import type {
  CatalogueColour,
  CatalogueResponse,
  CatalogueResponseItem,
} from './schema';
import { catalogueQuerySchema } from './schema';
import checkRateLimit from '../_middleware/checkRateLimit';
import validateApiKey from '../_middleware/validateApiKey';
import isPartnerFeed from '../_utils/isPartnerFeed';
import logApiRequest from '../_utils/logApiRequest';

/**
 * The feed's colour for the colour the Stock Explorer badge shows. Orange and
 * spirit have no place in the feed's set, so they go out as null rather than
 * be filed under a colour they are not.
 */
const FEED_COLOUR: Record<WineColour, CatalogueColour | null> = {
  red: 'red',
  white: 'white',
  rose: 'rose',
  sparkling: 'sparkling',
  fortified: 'fortified',
  orange: null,
  spirit: null,
};

/**
 * GET /api/v1/catalogue
 *
 * Live consumer catalogue for the public portals — availability straight from
 * WMS stock, priced with the Pricing Manager's own rates (matches that
 * screen).
 *
 * @example
 *   GET /api/v1/catalogue?feed=trade&category=Wine
 *   Authorization: Bearer cc_live_xxxxxxxxxxxxxxxx
 */
export const GET = async (request: NextRequest) => {
  const startTime = Date.now();
  const endpoint = '/api/v1/catalogue';

  const authResult = await validateApiKey(request);
  if (!authResult.success) {
    void logApiRequest({
      request,
      endpoint,
      statusCode: 401,
      responseTimeMs: Date.now() - startTime,
      errorMessage: 'Invalid or missing API key',
    });
    return authResult.error;
  }

  const { apiKeyId, partnerId, permissions } = authResult.data;

  if (!permissions.includes('read:inventory')) {
    await logApiRequest({
      request,
      endpoint,
      statusCode: 403,
      responseTimeMs: Date.now() - startTime,
      apiKeyId,
      partnerId,
      errorMessage: 'Missing read:inventory permission',
    });
    return NextResponse.json(
      { error: 'Insufficient permissions' },
      { status: 403 },
    );
  }

  const rateLimitResult = await checkRateLimit(apiKeyId);
  if (!rateLimitResult.allowed) {
    await logApiRequest({
      request,
      endpoint,
      statusCode: 429,
      responseTimeMs: Date.now() - startTime,
      apiKeyId,
      partnerId,
      errorMessage: 'Rate limit exceeded',
    });
    return rateLimitResult.error;
  }

  try {
    const searchParams = request.nextUrl.searchParams;
    const queryResult = catalogueQuerySchema.safeParse({
      feed: searchParams.get('feed') ?? undefined,
      category: searchParams.get('category') ?? undefined,
      ownerId: searchParams.get('ownerId') ?? undefined,
      search: searchParams.get('search') ?? undefined,
      stock: searchParams.get('stock') ?? undefined,
    });

    if (!queryResult.success) {
      await logApiRequest({
        request,
        endpoint,
        statusCode: 400,
        responseTimeMs: Date.now() - startTime,
        apiKeyId,
        partnerId,
        errorMessage: 'Invalid query parameters',
      });
      return NextResponse.json(
        {
          error: 'Invalid query parameters',
          details: queryResult.error.issues,
        },
        { status: 400 },
      );
    }

    const { feed, category, ownerId, search, stock } = queryResult.data;

    /*
      A partner feed is what a distributor builds pre-orders on. It shows the
      whole book, but as one supplier: trade pricing only, and every line
      presented as Craft & Culture. Who actually holds a wine, and what a
      private client pays for it, are ours — not a distributor's to read off an
      integration. Enforced here rather than in the query so there is one place
      to check what a key is allowed to see.
    */
    const partnerFeed = isPartnerFeed(permissions);

    // A partner cannot slice the book by owner either — that would disclose
    // through the filter what the payload withholds.
    const effectiveOwnerId = partnerFeed ? undefined : ownerId;

    const [landed, inbound] = await Promise.all([
      stock === 'inbound'
        ? Promise.resolve([])
        : getCatalogueRows({ category, ownerId: effectiveOwnerId, search }),
      stock === 'available'
        ? Promise.resolve([])
        : getCatalogueInboundRows({ category, search }),
    ]);

    /*
      One row per wine, carrying both what is on the shelf and what is coming.
      Asked for by an integrating partner: they need to know whether they can
      sell a wine now or are taking an order against a shipment, and a feed that
      answers that in two separate calls makes them reconcile it themselves.
    */
    const merged = new Map<
      string,
      CatalogueRow & { inTransitBottles: number; eta: Date | null }
    >();

    for (const row of landed) {
      merged.set(row.lwin18, { ...row, inTransitBottles: 0, eta: null });
    }

    for (const row of inbound) {
      const held = merged.get(row.lwin18);

      // A wine coming in with no price is not offered: a zero reads as a price
      if (!held && !(row.ibPerBottle > 0)) continue;

      if (held) {
        held.inTransitBottles += row.availableBottles;
        // The soonest arrival is the one a pre-order is promised against.
        if (!held.eta || (row.eta && row.eta < held.eta)) held.eta = row.eta;
        continue;
      }

      merged.set(row.lwin18, {
        ...row,
        availableCases: 0,
        availableBottles: 0,
        inTransitBottles: row.availableBottles,
        eta: row.eta,
      });
    }

    /*
      Colour and sub-region are properties of the wine, so both are looked up
      by its wine code (LWIN7) after the rows are built: no join is added to the
      priced queries, and no row can be multiplied or dropped by a lookup.
      Colour is the Stock Explorer badge's own (a colour set by staff, else
      Liv-ex); sub-region is Liv-ex's, one lwin_wines row per LWIN7.
    */
    const wineKeys = [
      ...new Set(
        [...merged.keys()]
          .map(wineKeyOf)
          .filter((key) => WINE_KEY_PATTERN.test(key)),
      ),
    ];
    // Both lookups are extras: a failure leaves the fields null, never the feed empty
    const [colours, subRegionRows] = await Promise.all([
      getWineColours(wineKeys).catch((error: unknown) => {
        logger.error('Catalogue colour lookup failed', { error });
        return { byLwin7: {} as Record<string, WineColour | undefined> };
      }),
      wineKeys.length === 0
        ? Promise.resolve([])
        : db
            .select({
              lwin: lwinWines.lwin,
              region: lwinWines.region,
              country: lwinWines.country,
              subRegion: lwinWines.subRegion,
            })
            .from(lwinWines)
            .where(inArray(lwinWines.lwin, wineKeys))
            .catch((error: unknown) => {
              logger.error('Catalogue sub-region lookup failed', { error });
              return [] as {
                lwin: string;
                region: string | null;
                country: string | null;
                subRegion: string | null;
              }[];
            }),
    ]);
    // The wine register's place names, used where the product record has none
    const placeByKey = new Map(subRegionRows.map((row) => [row.lwin, row]));

    const data: CatalogueResponseItem[] = [...merged.values()].map((r) => {
      const useRetail = feed === 'retail' && !partnerFeed;
      const status =
        r.availableBottles > 0
          ? 'available'
          : r.inTransitBottles > 0
            ? 'in_transit'
            : 'unavailable';

      const wineKey = wineKeyOf(r.lwin18);
      const colour = colours.byLwin7[wineKey];

      return {
        lwin18: r.lwin18,
        product: r.product,
        producer: r.producer,
        vintage: r.vintage,
        region: r.region || placeByKey.get(wineKey)?.region || null,
        subRegion: placeByKey.get(wineKey)?.subRegion || null,
        country: r.country || placeByKey.get(wineKey)?.country || null,
        category: r.category,
        colour: colour ? FEED_COLOUR[colour] : null,
        /*
          Always Craft & Culture. The feed reaches customers through the price
          lists, and every row named its real owner in the payload, members
          included (Ihab Toma, Alain Brahamcha…), for anyone with the price
          list to read. Our own screens read the owner from the database.
        */
        owner: 'Craft & Culture',
        format: `${r.caseConfig}×${r.bottleSize ?? ''}`,
        caseConfig: r.caseConfig,
        /* Added beside the old fields: a pack of one is sold by the bottle */
        unit: r.caseConfig === 1 ? ('bottle' as const) : ('case' as const),
        bottleSize: r.bottleSize,
        status,
        availableCases: r.availableCases,
        availableBottles: r.availableBottles,
        inTransitBottles: r.inTransitBottles,
        pricePerBottle: useRetail ? r.pcPerBottle : r.ibPerBottle,
        pricePerCase: useRetail ? r.pcPerCase : r.ibPerCase,
        /*
          Each feed carries its own price only. The private-client feed used to
          carry the trade price as well, so a private client could read our
          in-bond price and margin off every wine. Withheld entirely rather
          than zeroed: a zero reads as a price.
        */
        ...(useRetail
          ? { pc: { perBottle: r.pcPerBottle, perCase: r.pcPerCase } }
          : { ib: { perBottle: r.ibPerBottle, perCase: r.ibPerCase } }),
        // Only meaningful while something is still coming.
        eta: r.inTransitBottles > 0 && r.eta ? r.eta.toISOString() : null,
        firstReceivedAt: r.firstReceivedAt
          ? new Date(r.firstReceivedAt).toISOString()
          : null,
      };
    });

    const response: CatalogueResponse = {
      data,
      meta: {
        feed: partnerFeed ? 'trade' : feed,
        stock,
        totalCount: data.length,
      },
    };

    await logApiRequest({
      request,
      endpoint,
      statusCode: 200,
      responseTimeMs: Date.now() - startTime,
      apiKeyId,
      partnerId,
    });

    return NextResponse.json(response, {
      // Per-key data (partner feeds are masked): never cache in a shared CDN
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    logger.error('Error fetching catalogue:', error);
    await logApiRequest({
      request,
      endpoint,
      statusCode: 500,
      responseTimeMs: Date.now() - startTime,
      apiKeyId,
      partnerId,
      errorMessage: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 },
    );
  }
};
