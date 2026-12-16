import { and, eq } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import {
  STOCK_OWNER_PARTNER_TYPES,
} from '@/app/_auth/constants/accessProfiles';
import getCurrentUser from '@/app/_auth/data/getCurrentUser';
import getCellarRole from '@/app/_cellar/data/getCellarRole';
import decryptIdentityFile from '@/app/_cellar/utils/decryptIdentityFile';
import resolvePartnerForUser from '@/app/_partners/data/resolvePartnerForUser';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';
import db from '@/database/client';
import { partnerIdentityDocuments } from '@/database/schema';
import { readStoredFileBuffer } from '@/lib/blob/privateFiles';
import isVercelBlobUrl from '@/utils/isVercelBlobUrl';
import tryCatch from '@/utils/tryCatch';

/**
 * Serve an identity document to someone entitled to see it
 *
 * Documents are stored encrypted (new ones in the private Blob store, older
 * ones in the public store) and the stored URL is never given to a browser.
 * This route checks who is asking, fetches the blob server-side and streams
 * the bytes back, so the only thing a client ever holds is a URL that stops
 * working when their session does.
 *
 * C&C staff admins may read any member's document; a member may read only
 * their own.
 */
export const GET = async (request: Request) => {
  const url = new URL(request.url);
  const documentType = url.searchParams.get('type');
  const requestedPartnerId = url.searchParams.get('partnerId');

  if (!documentType) {
    return NextResponse.json({ error: 'Missing type' }, { status: 400 });
  }

  const [user] = await tryCatch(getCurrentUser());

  if (!user) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  }

  /*
    C&C staff only. Some partners hold admin logins, and role alone would let
    them stream every member's Emirates ID or passport.
  */
  const isAdmin = user.role === 'admin' && isTeamMember(user);

  /*
    A member's own partner is resolved from the session, never taken from the
    query string. Trusting partnerId from the caller would turn this route
    into a way to read anyone's ID by guessing a uuid.
  */
  const ownPartner = isAdmin
    ? null
    : await resolvePartnerForUser(
        user.id,
        [...STOCK_OWNER_PARTNER_TYPES],
        user.partnerId,
      );

  const partnerId = isAdmin ? requestedPartnerId : (ownPartner?.id ?? null);

  if (!partnerId) {
    return NextResponse.json({ error: 'Not permitted' }, { status: 403 });
  }

  /*
    The holder's own documents only. Someone the cellar is shared with
    resolves to the same partner, and without this a spouse or PA could
    stream the holder's Emirates ID or passport.
  */
  if (
    !isAdmin &&
    ownPartner?.type === 'private_collector' &&
    (await getCellarRole(partnerId, user.id)) !== 'holder'
  ) {
    return NextResponse.json({ error: 'Not permitted' }, { status: 403 });
  }

  const [document] = await db
    .select()
    .from(partnerIdentityDocuments)
    .where(
      and(
        eq(partnerIdentityDocuments.partnerId, partnerId),
        eq(partnerIdentityDocuments.documentType, documentType),
      ),
    )
    .limit(1);

  if (!document) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // The stored URL is fetched server-side, so it must be one of ours.
  if (!isVercelBlobUrl(document.fileUrl)) {
    return NextResponse.json({ error: 'Unavailable' }, { status: 500 });
  }

  /*
    New documents are in the private store, older ones in the public store;
    readStoredFileBuffer reads either with the right credentials.
  */
  const [stored] = await tryCatch(readStoredFileBuffer(document.fileUrl));

  if (!stored) {
    return NextResponse.json({ error: 'Unavailable' }, { status: 502 });
  }

  /*
    Documents are stored encrypted; ones uploaded before encryption are read
    as they are. Decrypted here, server-side, so the browser only ever sees the
    plain document behind this session check.
  */
  const [plain, decryptError] = await tryCatch(
    Promise.resolve().then(() => decryptIdentityFile(stored)),
  );

  if (!plain || decryptError) {
    return NextResponse.json({ error: 'Unavailable' }, { status: 500 });
  }

  /*
    The filename came from whoever uploaded it and is interpolated into a
    response header, so a name containing CR or LF would let the uploader append
    headers of their own. Stripping quotes was not enough. Everything outside a
    conservative set is replaced for the plain parameter, and the real name is
    carried in the RFC 5987 form where it is percent-encoded anyway.
  */
  const safeName =
    document.fileName.replace(/[^A-Za-z0-9._ -]/g, '_').slice(0, 120) ||
    'document';

  return new NextResponse(new Uint8Array(plain), {
    headers: {
      'Content-Type': document.mimeType,
      'Content-Disposition': `inline; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(document.fileName)}`,
      /* Never cached by a proxy, and not left in the browser's disk cache. */
      'Cache-Control': 'private, no-store, max-age=0',
      /*
        The type is taken from sniffing the bytes at upload and is one of four
        we allow, but saying so stops a browser deciding for itself that a
        government ID is something it should execute.
      */
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
};
