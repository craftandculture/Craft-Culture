import { getSessionCookie } from 'better-auth/cookies';
import { NextRequest, NextResponse } from 'next/server';

import clientConfig from './client.config';
import {
  WMS_DEVICE_COOKIE,
  WMS_DEVICE_COOKIE_MAX_AGE_SECONDS,
  WMS_DEVICE_HEADER,
  WMS_DEVICE_TOKEN_PREFIX,
} from './lib/wms/deviceTokenCookie';
import constantTimeEqual from './utils/constantTimeEqual';

const protectedRoutes = [
  /(?:^|\/)([\w-]+\/)?platform/,
  /(?:^|\/)([\w-]+\/)?welcome/,
];

/** WMS routes that can be accessed with device token */
const wmsRoutes = [/\/platform\/admin\/wms/, /\/wms\//];

export const middleware = async (request: NextRequest) => {
  const { pathname, searchParams } = request.nextUrl;
  const wmsDeviceToken = process.env.WMS_DEVICE_TOKEN?.trim();
  const isWmsRoute = wmsRoutes.some((route) => route.test(pathname));

  if (isWmsRoute) {
    /*
      Enterprise Browser / TC27 scanners can only open a link, so the first
      visit carries ?device_token=. Swap it for an httpOnly cookie and redirect
      to the same URL without it, so the token is not left in the address bar,
      history or a Referer header. Later requests (pages, tRPC, the print
      download) authenticate with the cookie or an x-device-token header.
    */
    const queryToken = searchParams.get('device_token')?.trim();
    const heldCookie = request.cookies.get(WMS_DEVICE_COOKIE)?.value;
    if (
      queryToken &&
      wmsDeviceToken &&
      constantTimeEqual(queryToken, wmsDeviceToken)
    ) {
      const cleanUrl = request.nextUrl.clone();
      cleanUrl.searchParams.delete('device_token');
      const response = NextResponse.redirect(cleanUrl);
      response.headers.set('Referrer-Policy', 'no-referrer');
      // A scanner that already has a token of its own keeps it rather than going back to the shared one
      if (heldCookie?.startsWith(WMS_DEVICE_TOKEN_PREFIX)) return response;
      response.cookies.set(WMS_DEVICE_COOKIE, queryToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: WMS_DEVICE_COOKIE_MAX_AGE_SECONDS,
      });
      response.headers.set('Referrer-Policy', 'no-referrer');
      return response;
    }

    const deviceToken =
      request.headers.get(WMS_DEVICE_HEADER)?.trim() ??
      request.cookies.get(WMS_DEVICE_COOKIE)?.value;

    /*
      A scanner's own token is checked against the database by the device
      sign-in, which middleware cannot reach; here its prefix only decides the
      route. A made-up one gets no further than that sign-in, which refuses it.
      The shared token is compared in constant time (no node crypto here).
    */
    const isDeviceCredential = Boolean(
      deviceToken &&
        (deviceToken.startsWith(WMS_DEVICE_TOKEN_PREFIX) ||
          (wmsDeviceToken && constantTimeEqual(deviceToken, wmsDeviceToken))),
    );
    if (deviceToken && isDeviceCredential) {
      // A scanner whose session has lapsed signs in again by itself
      const hasDeviceSession =
        getSessionCookie(request, {
          cookiePrefix: clientConfig.cookiePrefix,
        }) !== null;
      if (!hasDeviceSession) {
        const signIn = new URL('/api/auth/device', request.url);
        signIn.searchParams.set(
          'redirect',
          `${pathname}${request.nextUrl.search}`,
        );
        const response = NextResponse.redirect(signIn);
        response.headers.set('Referrer-Policy', 'no-referrer');
        return response;
      }

      const response = NextResponse.next();
      response.headers.set('x-pathname', pathname);
      response.headers.set('Referrer-Policy', 'no-referrer');
      // Slide the device cookie so a scanner in daily use never reaches its end
      if (request.cookies.get(WMS_DEVICE_COOKIE)?.value === deviceToken) {
        response.cookies.set(WMS_DEVICE_COOKIE, deviceToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: WMS_DEVICE_COOKIE_MAX_AGE_SECONDS,
        });
      }
      return response;
    }
  }

  // Only a real session cookie counts; an arbitrary Authorization header does not
  const hasSession =
    getSessionCookie(request, {
      cookiePrefix: clientConfig.cookiePrefix,
    }) !== null;

  if (protectedRoutes.some((route) => route.test(pathname)) && !hasSession) {
    // A signed-out scanner lands on the warehouse PIN, not the email sign-in
    const door = isWmsRoute ? '/warehouse' : '/sign-in';
    return NextResponse.redirect(
      new URL(`${door}?next=${encodeURIComponent(pathname)}`, request.url),
    );
  }

  // Add pathname header for server components to access current route
  const response = NextResponse.next();
  response.headers.set('x-pathname', pathname);
  return response;
};

export const config = {
  matcher: ['/((?!api|_next/static|_next/image|favicon.ico|s3).*)'],
};
