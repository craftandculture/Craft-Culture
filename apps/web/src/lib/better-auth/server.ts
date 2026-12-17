import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from 'better-auth/api';
import { nextCookies } from 'better-auth/next-js';
import { admin, magicLink } from 'better-auth/plugins';

import logAdminActivity from '@/app/_admin/utils/logAdminActivity';
import notifyAdminsOfNewUser from '@/app/_auth/utils/notifyAdminsOfNewUser';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';
import clientConfig from '@/client.config';
import db from '@/database/client';
import * as schema from '@/database/schema';
import serverConfig from '@/server.config';
import logger from '@/utils/logger';
import logUserActivity from '@/utils/logUserActivity';

import rateLimitStore from './rateLimitStore';
import warehouseSignIn from './warehouseSignIn';
import encrypt from '../encryption/encrypt';
import loops from '../loops/client';

const isVercelProduction = process.env.VERCEL_ENV === 'production';

/*
  A preview build trusts its own address and nothing else, so sign-in can be
  tested before a merge. Production never takes this path.
*/
const isVercelPreview = process.env.VERCEL_ENV === 'preview';
const previewOrigins = isVercelPreview
  ? [process.env.VERCEL_BRANCH_URL, process.env.VERCEL_URL]
      .filter((host): host is string => Boolean(host))
      .map((host) => `https://${host}`)
  : [];

const authServerClient = betterAuth({
  baseURL: isVercelProduction
    ? 'https://wine.craftculture.xyz'
    : (previewOrigins[0] ?? serverConfig.appUrl.toString()),
  basePath: '/api/auth',
  secret: serverConfig.betterAuthSecret,
  session: {
    // 30 days idle timeout; updateAge slides it daily so active users stay
    // signed in. (Was 399 days — a stolen cookie stayed valid for over a year.)
    // Only affects NEW sessions; existing sessions keep their original expiry.
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24, // Refresh session daily
  },
  rateLimit: {
    // Keep better-auth's default global throttle (already active in prod), and
    // add a tight rule on the magic-link SEND endpoint to stop email-bombing /
    // enumeration — each magic-link email costs a Loops send.
    enabled: true,
    window: 60,
    max: 100,
    customRules: {
      '/sign-in/magic-link': { window: 300, max: 10 },
    },
    // Counts shared by every server, not kept per server in memory
    customStorage: rateLimitStore,
  },
  plugins: [
    admin({
      impersonationSessionDuration: 60 * 60, // 1 hour
    }),
    magicLink({
      // Default is 5 minutes, which frequently expires before corporate email
      // (Outlook / Safe Links queuing) delivers and the user clicks — landing
      // them back on /sign-in. Give a comfortable window; links are single-use.
      expiresIn: 60 * 30, // 30 minutes
      // Keep only a hash of each token, so a read of the verifications table
      // cannot be turned into a sign-in as whoever was just sent a link
      storeToken: 'hashed',
      sendMagicLink: async ({ email, token, url }) => {
        // Build a landing page URL instead of the direct API verify URL.
        // Email clients often prefetch links for security scanning, which
        // consumes magic link tokens. Our /auth/verify page only redirects
        // via JS (which email scanners don't execute), protecting the token.
        const verifyUrl = new URL(url);
        const landingPageUrl = `${verifyUrl.origin}/auth/verify${verifyUrl.search}`;

        logger.info('[Better Auth] Sending magic link', {
          email,
          tokenLength: token?.length,
          env: serverConfig.env,
        });

        if (serverConfig.env !== 'production') {
          logger.dev('You are in development mode, so no email will be sent');
          logger.dev('Email:', email);
          logger.dev('Token:', token);
          logger.dev('URL:', landingPageUrl);
          return;
        }

        const result = await loops.sendTransactionalEmail({
          transactionalId: 'cmglxdfzwzzscz00inq1dm56c',
          email,
          dataVariables: {
            token,
            url: landingPageUrl,
            magicLink: landingPageUrl,
          },
        });

        logger.info('[Better Auth] Magic link email sent', {
          email,
          success: result.success,
        });
      },
    }),
    passkey({
      rpName: 'Craft & Culture',
      rpID: isVercelProduction ? 'craftculture.xyz' : 'localhost',
      origin: isVercelProduction
        ? 'https://wine.craftculture.xyz'
        : 'http://localhost:3000',
      advanced: {
        webAuthnChallengeCookie: 'craft-culture.passkey-challenge',
      },
    }),
    warehouseSignIn(),
    nextCookies(),
  ],
  socialProviders: {},
  advanced: {
    database: {
      generateId: () => crypto.randomUUID(),
    },
    cookiePrefix: clientConfig.cookiePrefix,
    defaultCookieAttributes: {
      sameSite: 'lax',
      // Secure on every deployed build, previews included; only local dev is plain http
      secure: process.env.NODE_ENV === 'production',
      httpOnly: true,
      // Explicit path ensures cookies are available site-wide
      path: '/',
    },
    // Disable CSRF for magic link verification to fix Edge browser issues
    // Magic links are already secure via token verification
    disableCSRFCheck: false,
  },
  trustedOrigins: isVercelProduction
    ? [
        // Explicit allow-list — no wildcards. A catch-all /*.craftculture.xyz/
        // would let any subdomain (e.g. a dangling-CNAME takeover) become a
        // trusted auth origin; a /craft-culture*.vercel.app/ wildcard trusts
        // public, predictable preview URLs. If a new origin needs auth, add it
        // here explicitly.
        'https://wine.craftculture.xyz',
        'https://www.wine.craftculture.xyz',
        'https://warehouse.craftculture.xyz',
        'https://craftculture.xyz',
        'https://www.craftculture.xyz',
        'https://craft-culture.vercel.app',
      ]
    : ['http://localhost:3000', ...previewOrigins],
  database: drizzleAdapter(db, {
    provider: 'pg',
    usePlural: true,
    schema,
  }),
  user: {
    additionalFields: {
      customerType: {
        type: 'string',
        required: true,
        defaultValue: 'b2c',
        input: false,
      },
      role: {
        type: 'string',
        required: true,
        defaultValue: 'user',
        input: false,
      },
      onboardingCompletedAt: {
        type: 'date',
        required: false,
        defaultValue: null,
        input: false,
      },
      pricingModelId: {
        type: 'string',
        required: false,
        defaultValue: null,
        input: false,
      },
      approvalStatus: {
        type: 'string',
        required: true,
        defaultValue: 'pending',
        input: false,
      },
      approvedAt: {
        type: 'date',
        required: false,
        defaultValue: null,
        input: false,
      },
      approvedBy: {
        type: 'string',
        required: false,
        defaultValue: null,
        input: false,
      },
    },
  },
  hooks: {
    /*
      The admin plugin's endpoints are for C&C staff only.

      The plugin lets any admin-role user call /admin/* directly: impersonate,
      but also update-user (change anyone's email, including their own to a
      C&C address that then passes every staff check), set-role, list-users
      and remove-user. The admin screens call impersonate from the browser
      (the cookie it sets does not survive a tRPC round trip), so the staff
      rule is enforced here, where every caller — browser or tRPC — has to
      pass. The audit entry is written by the session create hook below.
    */
    before: createAuthMiddleware(async (ctx) => {
      if (!ctx.path.startsWith('/admin/')) return;

      /* Runs as the impersonated user, who is usually not staff. */
      if (ctx.path === '/admin/stop-impersonating') return;

      const current = await getSessionFromCtx<{ role: string; email: string }>(
        ctx,
      );

      if (!isTeamMember(current?.user)) {
        throw new APIError('FORBIDDEN', {
          message: 'Only C&C staff can use the admin actions',
        });
      }
    }),
  },
  databaseHooks: {
    user: {
      create: {
        before: async (user) => {
          try {
            logger.info('[Better Auth] User creation started', {
              email: user.email,
              hasName: !!user.name,
              name: user.name,
            });

            // Named staff only, not the whole domain (see serverConfig.adminEmails)
            const isAdmin = serverConfig.adminEmails.includes(
              user.email.trim().toLowerCase(),
            );

            // If name is empty, use the email prefix as the name
            // This prevents database errors when Better Auth doesn't provide a name
            const name = user.name?.trim() || user.email.split('@')[0];

            return {
              data: {
                ...user,
                name,
                role: isAdmin ? 'admin' : 'user',
                approvalStatus: isAdmin ? 'approved' : 'pending',
              },
            };
          } catch (error) {
            logger.error('[Better Auth] Error in user.create.before hook', {
              error,
              email: user.email,
            });
            throw error;
          }
        },
        after: async (user) => {
          logger.info('[Better Auth] User created successfully', {
            userId: user.id,
            email: user.email,
            role: user.role,
            approvalStatus: user.approvalStatus,
          });

          // Log new user signup for admin monitoring
          void logUserActivity({
            userId: user.id,
            action: 'user.signup',
            entityType: 'user',
            entityId: user.id,
            ipAddress: null,
            userAgent: null,
            metadata: {
              email: user.email,
              customerType: user.customerType,
              role: user.role,
              approvalStatus: user.approvalStatus,
            },
          });

          // Notify admins if user needs approval
          if (user.approvalStatus === 'pending') {
            void notifyAdminsOfNewUser({
              id: user.id,
              email: user.email,
              name: user.name,
              customerType: user.customerType as string,
              createdAt: user.createdAt as Date,
            });
          }
        },
      },
    },
    account: {
      create: {
        before: async (account) => {
          const withEncryptedTokens = { ...account };

          if (account.accessToken) {
            withEncryptedTokens.accessToken = encrypt(
              account.accessToken,
              serverConfig.encryptionKeyBuffer,
            );
          }

          if (account.refreshToken) {
            withEncryptedTokens.refreshToken = encrypt(
              account.refreshToken,
              serverConfig.encryptionKeyBuffer,
            );
          }

          return {
            data: withEncryptedTokens,
          };
        },
      },
    },
    session: {
      create: {
        after: async (session) => {
          // An impersonation session is audited here, whichever route created
          // it, so the trail cannot be skipped by calling the auth endpoint
          // directly.
          const impersonatedBy = (session as { impersonatedBy?: string | null })
            .impersonatedBy;

          if (impersonatedBy) {
            try {
              const target = await db.query.users.findFirst({
                where: { id: session.userId },
                columns: { id: true, email: true, name: true },
              });

              await logAdminActivity({
                adminId: impersonatedBy,
                action: 'user.impersonation_started',
                entityType: 'user',
                entityId: session.userId,
                ipAddress: session.ipAddress ?? undefined,
                userAgent: session.userAgent ?? undefined,
                metadata: {
                  targetUserId: session.userId,
                  targetUserEmail: target?.email,
                  targetUserName: target?.name,
                  sessionId: session.id,
                },
              });
            } catch (error) {
              logger.error('[Better Auth] Failed to audit impersonation', {
                error,
                sessionId: session.id,
              });
            }
          }

          // Log all user sign-ins for admin monitoring
          void logUserActivity({
            userId: session.userId,
            action: 'user.signin',
            entityType: 'session',
            entityId: session.id,
            ipAddress: session.ipAddress ?? null,
            userAgent: session.userAgent ?? null,
            metadata: {
              sessionId: session.id,
            },
          });
        },
      },
    },
    verification: {
      create: {
        before: async (verification) => {
          logger.info('[Better Auth] Verification create BEFORE', {
            expiresAt: verification.expiresAt,
            hasValue: !!verification.value,
          });
          return { data: verification };
        },
        after: async (verification) => {
          logger.info('[Better Auth] Verification create AFTER', {
            id: verification.id,
          });
        },
      },
    },
  },
});

export default authServerClient;
