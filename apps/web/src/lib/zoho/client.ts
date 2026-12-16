/**
 * Zoho Books API Client
 *
 * OAuth2 client with automatic token refresh for Zoho Books API.
 * Uses refresh_token grant type since we have a pre-authorized refresh token.
 *
 * @see https://www.zoho.com/books/api/v3/oauth/
 */

import serverConfig from '@/server.config';
import logger from '@/utils/logger';

import countZohoCall from './countZohoCall';
import forgetSharedZohoToken from './forgetSharedZohoToken';
import getSharedZohoToken from './getSharedZohoToken';
import saveSharedZohoToken from './saveSharedZohoToken';
import type { ZohoTokenResponse } from './types';

interface TokenCache {
  accessToken: string;
  expiresAt: number;
}

// In-memory token cache
let tokenCache: TokenCache | null = null;

// Promise-based lock to prevent concurrent token refreshes
let tokenRefreshPromise: Promise<string> | null = null;

/**
 * Get Zoho API URLs based on configured region
 * - us: zoho.com (default)
 * - eu: zoho.eu (UAE/Europe)
 * - in: zoho.in (India)
 * - au: zoho.com.au (Australia)
 */
const getZohoUrls = () => {
  const region = serverConfig.zohoRegion || 'us';
  const domains = {
    us: {
      accounts: 'https://accounts.zoho.com',
      api: 'https://www.zohoapis.com/books/v3',
    },
    eu: {
      accounts: 'https://accounts.zoho.eu',
      api: 'https://www.zohoapis.eu/books/v3',
    },
    in: {
      accounts: 'https://accounts.zoho.in',
      api: 'https://www.zohoapis.in/books/v3',
    },
    au: {
      accounts: 'https://accounts.zoho.com.au',
      api: 'https://www.zohoapis.com.au/books/v3',
    },
  } satisfies Record<string, { accounts: string; api: string }>;
  return domains[region as keyof typeof domains] || domains.us;
};

/**
 * Check if Zoho integration is configured
 */
const isZohoConfigured = () => {
  return !!(
    serverConfig.zohoClientId &&
    serverConfig.zohoClientSecret &&
    serverConfig.zohoRefreshToken &&
    serverConfig.zohoOrganizationId
  );
};

/**
 * Refresh the access token using the stored refresh token
 */
const refreshAccessToken = async (): Promise<string> => {
  if (!isZohoConfigured()) {
    throw new Error('Zoho credentials not configured');
  }

  // Strip ALL whitespace (not just trailing) from credentials. Zoho client
  // IDs/secrets/refresh tokens never contain whitespace, and a stray newline
  // pasted into an env var — even mid-value — silently breaks the OAuth token
  // request (400 HTML from accounts.zoho.*) and froze the invoice sync for
  // weeks in Jul 2026. .trim() only handles the ends; this handles any position.
  //
  // Also strip LITERAL escape sequences ("\n" as two characters). A value
  // uploaded through a script can arrive with the escape written out rather
  // than interpreted; it is not whitespace, survived the line above, and on
  // 24 Oct 2026 every Zoho sync in Trigger.dev failed on a client ID ending
  // "…LH\n". Zoho credentials never contain a backslash.
  const clean = (value: string) => value.replace(/\\[nrt]/g, '').replace(/\s/g, '');
  const clientId = clean(serverConfig.zohoClientId!);
  const clientSecret = clean(serverConfig.zohoClientSecret!);
  const refreshToken = clean(serverConfig.zohoRefreshToken!);

  logger.info('Zoho token refresh starting', {
    clientIdPreview: `${clientId.slice(0, 10)}...${clientId.slice(-4)}`,
  });

  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
  });

  const { accounts: accountsUrl } = getZohoUrls();
  const tokenUrl = `${accountsUrl}/oauth/v2/token`;

  logger.info('Zoho token refresh request', { url: tokenUrl });

  // Add 30 second timeout
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    logger.info('Zoho token refresh response received', { status: response.status });

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Failed to refresh Zoho token', {
        status: response.status,
        error: errorText,
      });
      throw new Error(`Failed to refresh Zoho token: ${response.status} - ${errorText}`);
    }

    const data = (await response.json()) as ZohoTokenResponse;

    logger.info('Zoho token response parsed', {
      hasAccessToken: !!data.access_token,
      expiresIn: data.expires_in,
    });

    // Cache the token (Zoho tokens expire in 1 hour = 3600 seconds)
    tokenCache = {
      accessToken: data.access_token,
      expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
    };

    logger.info('Zoho token refreshed successfully', { expiresIn: data.expires_in });

    // Share it, so other instances do not each refresh on a cold start
    await saveSharedZohoToken(tokenCache);

    return data.access_token;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error('Zoho token refresh timeout after 30s');
      throw new Error('Zoho token refresh timed out');
    }
    throw error;
  }
};

/** A token is used only while it has more than five minutes left */
const isFresh = (cache: TokenCache | null): cache is TokenCache =>
  !!cache && cache.expiresAt > Date.now() + 5 * 60 * 1000;

/**
 * Take the token another instance stored in Postgres, or refresh one
 */
const loadOrRefreshToken = async () => {
  const shared = await getSharedZohoToken();
  if (isFresh(shared)) {
    tokenCache = shared;
    return shared.accessToken;
  }
  return refreshAccessToken();
};

/**
 * Get a valid access token, refreshing if needed.
 * Uses a promise-based lock so concurrent callers share a single refresh.
 * Checks this instance's cache, then the token shared in Postgres, and
 * only then asks Zoho for a new one.
 */
const getAccessToken = async (): Promise<string> => {
  // Check if we have a valid cached token (with 5 min buffer)
  if (isFresh(tokenCache)) {
    return tokenCache.accessToken;
  }

  // If a refresh is already in flight, wait for it
  if (tokenRefreshPromise) {
    return tokenRefreshPromise;
  }

  // Start a new refresh and share the promise
  tokenRefreshPromise = loadOrRefreshToken();
  try {
    return await tokenRefreshPromise;
  } finally {
    tokenRefreshPromise = null;
  }
};

/**
 * Make an authenticated request to the Zoho Books API
 */
const zohoFetch = async <T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> => {
  if (!isZohoConfigured()) {
    throw new Error('Zoho integration not configured');
  }

  const token = await getAccessToken();

  // Build URL with organization_id
  const { api: apiUrl } = getZohoUrls();
  const url = new URL(`${apiUrl}${endpoint}`);
  const orgId = serverConfig.zohoOrganizationId!.replace(/\s/g, '');
  url.searchParams.set('organization_id', orgId);

  logger.info('Zoho API request', {
    endpoint,
    apiUrl,
    orgId,
    region: serverConfig.zohoRegion,
    fullUrl: url.toString(),
  });

  // Against the 12,500-a-day cap; never blocks the call
  await countZohoCall(endpoint);

  // 60-second timeout for API calls
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60000);

  try {
    const response = await fetch(url.toString(), {
      ...options,
      headers: {
        ...options.headers,
        Authorization: `Zoho-oauthtoken ${token}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    // Zoho keeps only a limited number of live access tokens per refresh
    // token, so a cached one can be revoked well before it expires (a whole
    // shipment sync failed with 401 code 57 and worked on a later retry).
    // Drop the cached token and try once more with a fresh one.
    if (response.status === 401 && !isRetry) {
      logger.warn('Zoho API 401, refreshing token and retrying', { endpoint });
      if (tokenCache?.accessToken === token) {
        tokenCache = null;
      }
      await forgetSharedZohoToken(token);
      return zohoFetch<T>(endpoint, options, true);
    }

    if (!response.ok) {
      const errorText = await response.text();
      logger.error('Zoho API error', {
        endpoint,
        status: response.status,
        error: errorText,
      });
      throw new Error(`Zoho API error: ${response.status} - ${errorText}`);
    }

    return response.json() as Promise<T>;
  } catch (error) {
    clearTimeout(timeoutId);
    if (error instanceof Error && error.name === 'AbortError') {
      logger.error('Zoho API request timeout after 60s', { endpoint });
      throw new Error(`Zoho API request timed out: ${endpoint}`);
    }
    throw error;
  }
};

export { getAccessToken, getZohoUrls, isZohoConfigured, zohoFetch };
