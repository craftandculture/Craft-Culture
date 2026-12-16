import { TRPCError, initTRPC } from '@trpc/server';
import superjson from 'superjson';
import { ZodError } from 'zod';

import logger from '@/utils/logger';

import { Context } from './context';

export const t = initTRPC.context<Context>().create({
  transformer: superjson,
  errorFormatter: ({ shape, error }) => {
    logger.dev('error', error);

    /*
      A database driver error carries raw Postgres text naming tables,
      columns and values. In production the caller gets a generic message and
      the real one is logged. A message we wrote ourselves (a TRPCError,
      even one carrying a database cause) is kept. Every other message passes through as before,
      so a Zoho refusal or a parser's explanation still reaches staff.
    */
    const isDatabaseError = (value: unknown) =>
      value instanceof Error &&
      (value.name === 'PostgresError' ||
        ('code' in value &&
          typeof value.code === 'string' &&
          /^(?=.*\d)[0-9A-Z]{5}$/.test(value.code)));
    const cause = error.cause;
    const isUnexpected =
      cause instanceof Error &&
      !(cause instanceof TRPCError) &&
      error.message === cause.message &&
      (isDatabaseError(cause) ||
        isDatabaseError(cause.cause));

    if (isUnexpected && process.env.NODE_ENV === 'production') {
      logger.error('tRPC database error masked', { error: cause, path: shape.data.path });
      return {
        ...shape,
        message: 'Something went wrong. Please try again, or contact us if it keeps happening.',
        data: { ...shape.data, zodError: null },
      };
    }

    return {
      ...shape,
      data: {
        ...shape.data,
        zodError:
          error.cause instanceof ZodError ? error.cause.flatten() : null,
      },
    };
  },
});

/**
 * Create a server-side caller
 *
 * @see https://trpc.io/docs/server/server-side-calls
 */
export const createCallerFactory = t.createCallerFactory;

/**
 * 3. ROUTER & PROCEDURE (THE IMPORTANT BIT)
 *
 * These are the pieces you use to build your tRPC API. You should import these
 * a lot in the /src/server/api/routers folder
 */

/**
 * This is how you create new routers and subrouters in your tRPC API
 *
 * @see https://trpc.io/docs/router
 */
export const createTRPCRouter = t.router;
