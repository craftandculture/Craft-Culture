import { NextResponse } from 'next/server';

/**
 * GET /api/v1
 *
 * The base URL is not an endpoint, but partners open it in a browser first
 * (City Drinks did, 8 Dec 2026) and a "Page not found" reads as the API being
 * down. Point them at the endpoints and the docs instead. Needs no key.
 */
export const GET = () =>
  NextResponse.json({
    name: 'Craft & Culture API',
    version: 'v1',
    message:
      'This is the base URL. Call an endpoint below with your key in the header: Authorization: Bearer YOUR_API_KEY. A browser address bar cannot send that header; use curl, Postman or your system.',
    endpoints: {
      catalogue: 'https://wine.craftculture.xyz/api/v1/catalogue?stock=all',
      inventory: 'https://wine.craftculture.xyz/api/v1/inventory',
      product: 'https://wine.craftculture.xyz/api/v1/inventory/{lwin18}',
    },
    documentation: 'https://wine.craftculture.xyz/docs/api',
    openapi: 'https://wine.craftculture.xyz/api/v1/openapi.json',
  });
