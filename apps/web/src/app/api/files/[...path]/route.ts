import { and, eq, or } from 'drizzle-orm';
import { NextResponse } from 'next/server';

import getCurrentUser from '@/app/_auth/data/getCurrentUser';
import getPartnerUsers from '@/app/_privateClientOrders/data/getPartnerUsers';
import resolveOrderParty from '@/app/_privateClientOrders/utils/resolveOrderParty';
import visibleDocumentTypes from '@/app/_privateClientOrders/utils/visibleDocumentTypes';
import isTeamMember from '@/app/_teamTasks/utils/isTeamMember';
import db from '@/database/client';
import {
  logisticsDocuments,
  logisticsShipments,
  partnerMembers,
  privateClientOrderDocuments,
  privateClientOrders,
  quotes,
} from '@/database/schema';
import { readStoredFile } from '@/lib/blob/privateFiles';
import { CC_PRIVATE_BLOB_STORE_ID } from '@/utils/isVercelBlobUrl';
import tryCatch from '@/utils/tryCatch';

type Viewer = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** Types safe to show in the browser: no script can run in them */
const INLINE_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/heic',
  'image/avif',
]);

/**
 * Whether the viewer may open this file, decided by the records that hold it
 *
 * The file's address alone grants nothing: it must be on a record the viewer
 * can see. Quotes, order documents, shipment documents and delivery photos are
 * shared with the parties to them; anything else is for C&C staff. A file not
 * yet on any record is one just uploaded, and only its uploader may preview
 * it, from the folder named after them.
 *
 * Every record holding the address is checked, and every one must allow it.
 * Checking only the first let a partner attach a C&C file's address to their
 * own quote (or a distributor to an order's delivery photo) and then open it:
 * their own record said yes before the record that really owns the file was
 * ever asked.
 */
const mayOpen = async (viewer: Viewer, url: string, pathname: string) => {
  if (viewer.role === 'admin' && isTeamMember(viewer)) return true;

  const [quoteRows, documentRows, shipmentDocuments, deliveredRows] = await Promise.all([
    db
      .select({ userId: quotes.userId })
      .from(quotes)
      .where(or(eq(quotes.paymentProofUrl, url), eq(quotes.poAttachmentUrl, url))),
    db
      .select({
        documentType: privateClientOrderDocuments.documentType,
        partnerId: privateClientOrders.partnerId,
        distributorId: privateClientOrders.distributorId,
      })
      .from(privateClientOrderDocuments)
      .innerJoin(
        privateClientOrders,
        eq(privateClientOrderDocuments.orderId, privateClientOrders.id),
      )
      .where(eq(privateClientOrderDocuments.fileUrl, url)),
    db
      .select({
        partnerId: logisticsShipments.partnerId,
        uploadedBy: logisticsDocuments.uploadedBy,
      })
      .from(logisticsDocuments)
      .innerJoin(logisticsShipments, eq(logisticsDocuments.shipmentId, logisticsShipments.id))
      .where(eq(logisticsDocuments.fileUrl, url)),
    db
      .select({
        partnerId: privateClientOrders.partnerId,
        distributorId: privateClientOrders.distributorId,
      })
      .from(privateClientOrders)
      .where(eq(privateClientOrders.deliveryPhoto, url)),
  ]);

  const held =
    quoteRows.length + documentRows.length + shipmentDocuments.length + deliveredRows.length > 0;

  if (!held) {
    /*
      Everything else in the private store is the team's own: shipment group
      papers, freight quotes, export invoices, delivery notes, receiving photos
      and Team Task files.
    */
    if (isTeamMember(viewer)) return true;

    // Uploaded but not yet attached: the uploader's own folder only
    return [`payment-proofs/${viewer.id}/`, `po-documents/${viewer.id}/`].some(
      (folder) => pathname.startsWith(folder),
    );
  }

  // A quote's payment proof or PO: the quote's owner
  if (!quoteRows.every((row) => row.userId === viewer.id)) return false;

  // An order document: a party to the order who may see that type
  for (const document of documentRows) {
    const { party } = await resolveOrderParty(viewer, document);
    if (!party || !visibleDocumentTypes(party).includes(document.documentType)) return false;
  }

  // An order's delivery photo: anyone on the order
  for (const delivered of deliveredRows) {
    const { party } = await resolveOrderParty(viewer, delivered);
    if (!party) return false;
  }

  /*
    A shipment's documents: staff, or the wine partner the shipment is for.
    Every row holding this file is checked, not just the first: a partner who
    attached a C&C file's address to their own shipment would otherwise pass
    on their own row while C&C's row for the same file said no.
  */
  if (shipmentDocuments.length > 0 && !isTeamMember(viewer)) {
    // One partner's file only: the same file on two partners' shipments, or on one with no partner, is C&C's
    const partnerIds = new Set(shipmentDocuments.map((row) => row.partnerId));
    const [partnerId] = [...partnerIds];
    if (partnerIds.size !== 1 || !partnerId) return false;

    const [membership] = await db
      .select({ partnerId: partnerMembers.partnerId })
      .from(partnerMembers)
      .where(
        and(
          eq(partnerMembers.userId, viewer.id),
          eq(partnerMembers.partnerId, partnerId),
        ),
      )
      .limit(1);
    if (viewer.partnerId !== partnerId && !membership) return false;

    /*
      The same rule as the partner's shipment page: only what their own
      people uploaded. Being the shipment's partner opened every document on
      it, freight and agent invoices included, to anyone holding the link,
      and we mark freight up. Every row must pass, so one C&C upload of the
      file refuses it.
    */
    const people = await getPartnerUsers(partnerId);
    const allOwn = shipmentDocuments.every((row) =>
      Boolean(
        row.uploadedBy &&
          (row.uploadedBy === viewer.id || people.some((person) => person.id === row.uploadedBy)),
      ),
    );
    if (!allOwn) return false;
  }

  return true;
};

/**
 * Open a file from the private store, after checking who is asking
 *
 * Links to private files point here (see fileHref). The bytes are streamed from
 * the store server-side, so a browser never holds an address that works without
 * this check.
 */
export const GET = async (
  _request: Request,
  { params }: { params: Promise<{ path: string[] }> },
) => {
  const { path } = await params;
  const pathname = path.map((part) => decodeURIComponent(part)).join('/');

  /*
    Identity documents are served only by /api/cellar/identity, which applies
    the holder-or-staff rule and decrypts. Through here they would fall under
    the team's catch-all rule.
  */
  if (!pathname || pathname.includes('..') || pathname.startsWith('identity/')) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const [viewer] = await tryCatch(getCurrentUser());

  if (!viewer) {
    return NextResponse.json(
      { error: 'Please sign in to open this file' },
      { status: 401 },
    );
  }

  const url = `https://${CC_PRIVATE_BLOB_STORE_ID}.private.blob.vercel-storage.com/${path.join('/')}`;

  if (!(await mayOpen(viewer, url, pathname))) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const [file] = await tryCatch(readStoredFile(url));

  if (!file) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const name = (pathname.split('/').pop() ?? 'document')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .slice(0, 120);

  /*
    Shown in the browser only for types that cannot run script: PDFs and
    raster images. Anything else (HTML, SVG, text, Office files, or an old
    file migrated with whatever type it was given) downloads, and the sandbox
    policy stops it scripting the app's origin if a browser renders it anyway.
  */
  const contentType = (file.contentType || 'application/octet-stream').toLowerCase();
  // image/jpg is not a registered type, but uploads carry it: serve it as image/jpeg
  const rawBaseType = contentType.split(';')[0]?.trim() ?? '';
  const baseType = rawBaseType === 'image/jpg' ? 'image/jpeg' : rawBaseType;
  const inline = INLINE_TYPES.has(baseType);

  return new NextResponse(file.body, {
    headers: {
      'Content-Type': inline ? baseType : contentType,
      'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename="${name}"`,
      /*
        Chrome refuses to show a PDF under a sandbox policy, so PDFs (which
        open in the browser's own viewer, away from the app's scripts) go
        without it.
      */
      ...(baseType === 'application/pdf'
        ? {}
        : { 'Content-Security-Policy': "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'" }),
      'Cache-Control': 'private, no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
};
