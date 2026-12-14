'use client';

import { IconFileInvoice, IconLoader2, IconUpload } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { upload } from '@vercel/blob/client';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { useDropzone } from 'react-dropzone';

import { useTRPCClient } from '@/lib/trpc/browser';

import linesFromExtraction from '../utils/linesFromExtraction';
import type { ExtractedItem } from '../utils/linesFromExtraction';

interface DropCard {
  key: string;
  name: string;
  state: 'reading' | 'ready' | 'problem';
  text: string;
  number?: string;
  warnings?: string[];
}

const readAsDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error('The file could not be read'));
    reader.readAsDataURL(file);
  });

/**
 * Drop supplier invoices here: each becomes a purchase
 *
 * The file is kept (private store), read by the same reader shipments use
 * (PDF and photos by Claude, spreadsheets by heading), and saved as a
 * purchase with its lines in bottles. What the reader was unsure of comes back
 * as a warning on the card instead of being guessed.
 */
const InvoiceDrop = () => {
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const [cards, setCards] = useState<DropCard[]>([]);

  const update = (key: string, patch: Partial<DropCard>) =>
    setCards((all) => all.map((card) => (card.key === key ? { ...card, ...patch } : card)));

  const readOne = useCallback(
    async (file: File) => {
      const key = `${file.name}-${Date.now()}-${Math.random()}`;
      setCards((all) => [{ key, name: file.name, state: 'reading', text: 'Reading invoice…' }, ...all]);

      try {
        if (file.size > 10 * 1024 * 1024) throw new Error('Files must be under 10MB.');
        const isSheet = /\.(xlsx|xls|csv)$/i.test(file.name) || /sheet|excel|csv/i.test(file.type);
        const fileType = file.type === 'image/jpg' ? 'image/jpeg' : file.type;
        if (!isSheet && !['application/pdf', 'image/png', 'image/jpeg'].includes(fileType)) {
          throw new Error('Drop a PDF, Excel file, or a PNG/JPEG photo of the invoice.');
        }

        const [stored, base64] = await Promise.all([
          upload(file.name, file, { access: 'private', handleUploadUrl: '/api/upload/blob' }).catch(() => null),
          readAsDataUrl(file),
        ]);

        let supplier = '';
        let invoiceNumber: string | null = null;
        let invoiceDate: string | null = null;
        let currency: string | null = null;
        let invoiceTotal: number | null = null;
        let items: ExtractedItem[] = [];

        if (isSheet) {
          const sheet = await trpcClient.logistics.admin.extractSheet.mutate({ file: base64, fileName: file.name });
          currency = sheet.currency ?? null;
          invoiceTotal = sheet.declared?.value ?? null;
          items = sheet.items as ExtractedItem[];
        } else {
          const result = await trpcClient.logistics.admin.extractDocument.mutate({
            file: base64,
            fileType: fileType as 'application/pdf' | 'image/png' | 'image/jpeg',
            documentType: 'commercial_invoice',
          });
          const data = result.data;
          supplier = data.vendor ?? data.shipper ?? '';
          invoiceNumber = data.documentNumber ?? null;
          invoiceDate = data.documentDate?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] ?? null;
          currency = data.currency?.slice(0, 3).toUpperCase() ?? null;
          invoiceTotal = data.totalAmount ?? null;
          items = (data.lineItems ?? []) as ExtractedItem[];
        }

        const { lines, unread } = linesFromExtraction(items);
        if (lines.length === 0) throw new Error('No wine lines could be read from this file.');

        const warnings: string[] = [];
        if (!supplier) warnings.push('Supplier name not found: check it on the purchase');
        if (!currency) warnings.push('No currency stated on the invoice');
        if (unread.length) warnings.push(`${unread.length} line(s) could not be read: ${unread.slice(0, 3).join(', ')}`);
        const sum = lines.reduce((s, l) => s + (l.lineTotal ?? 0), 0);
        if (invoiceTotal && Math.abs(sum - invoiceTotal) > 1) {
          warnings.push(`Lines add up to ${sum.toFixed(2)}, the invoice total is ${invoiceTotal.toFixed(2)}`);
        }

        const created = await trpcClient.buying.createPurchase.mutate({
          supplierName: supplier || file.name.replace(/\.[^.]+$/, ''),
          invoiceNumber,
          invoiceDate,
          currency,
          invoiceTotal,
          documentUrl: stored?.url ?? null,
          documentName: file.name,
          route: 'direct_rak',
          warnings,
          lines,
        });

        update(key, {
          state: warnings.length ? 'problem' : 'ready',
          number: created.number,
          warnings,
          text: `${created.number} · ${created.lines} lines · ${lines.reduce((s, l) => s + l.bottles, 0)} btl${currency ? ` · ${currency} ${sum.toLocaleString('en-GB', { maximumFractionDigits: 0 })}` : ''} · ${created.matched} of ${created.lines} wines recognised`,
        });
        void queryClient.invalidateQueries({ queryKey: [['buying']] });
      } catch (error) {
        update(key, { state: 'problem', text: error instanceof Error ? error.message : 'The invoice could not be read.' });
      }
    },
    [trpcClient, queryClient],
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    noClick: true,
    onDrop: (files) => files.forEach((file) => void readOne(file)),
  });

  return (
    <div className="space-y-3">
      <div
        {...getRootProps()}
        className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed px-4 py-4 transition ${
          isDragActive ? 'border-text-primary bg-surface-secondary' : 'border-border-muted bg-surface-primary'
        }`}
      >
        <input {...getInputProps()} />
        <div className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-surface-secondary text-text-muted">
            <IconUpload size={18} />
          </span>
          <div>
            <p className="text-sm font-semibold">Drop supplier invoices here</p>
            <p className="text-xs text-text-muted">PDF, Excel or a photo. Several at once: each becomes its own purchase.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={open}
          className="rounded-lg border border-border-muted bg-surface-primary px-3 py-2 text-sm font-medium shadow-sm"
        >
          Choose files
        </button>
      </div>

      {cards.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {cards.map((card) => (
            <div key={card.key} className="flex min-w-0 items-start gap-3 rounded-xl border border-border-muted bg-surface-primary p-3 shadow-sm">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-secondary text-text-muted">
                {card.state === 'reading' ? <IconLoader2 size={16} className="animate-spin" /> : <IconFileInvoice size={16} />}
              </span>
              <div className="min-w-0 text-sm">
                <p className="truncate font-medium">{card.name}</p>
                <p className={`text-xs ${card.state === 'problem' && !card.number ? 'text-red-600 dark:text-red-400' : 'text-text-muted'}`}>
                  {card.text}
                </p>
                {card.warnings?.map((w) => (
                  <p key={w} className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">⚠ {w}</p>
                ))}
                {card.number && (
                  <Link href={`/platform/admin/buying/${card.number}`} className="mt-1 inline-block text-xs font-medium underline">
                    Check it and say why you bought it
                  </Link>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default InvoiceDrop;
