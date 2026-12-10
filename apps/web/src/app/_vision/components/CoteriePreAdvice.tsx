'use client';

import { IconFileCode } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

import useTRPC from '@/lib/trpc/browser';

import downloadVisionFile from '../utils/downloadVisionFile';

const TYPES = [
  { value: 'PUR', label: 'Purchase from a supplier' },
  { value: 'CTO', label: 'Our stock moving in from another bond' },
  { value: 'SPL', label: 'Supplier samples' },
] as const;

const field = 'border-border-muted bg-surface-primary mt-1 h-9 w-full rounded-lg border px-2.5 text-sm';
const label = 'text-text-muted text-[11px] font-semibold';

interface CoteriePreAdviceProps {
  shipmentId: string;
  shipmentNumber: string;
}

/**
 * The Coterie Vaults pre-advice for a shipment into the UK bond, as Vision XML
 *
 * The lines come from the shipment; only the supplier and the expected date
 * are asked for. Each member's lines carry their reserve code so the wine is
 * receipted onto their reserve. Download only until Coterie's API is live;
 * the shipment number is the reference the haulier books in with.
 */
const CoteriePreAdvice = ({ shipmentId, shipmentNumber }: CoteriePreAdviceProps) => {
  const api = useTRPC();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<(typeof TYPES)[number]['value']>('PUR');
  const [expected, setExpected] = useState('');
  const [supplier, setSupplier] = useState({
    name: '',
    contactName: '',
    line1: '',
    town: '',
    postcode: '',
    country: '',
    phone: '',
    email: '',
  });
  const [shipper, setShipper] = useState('');
  const [problems, setProblems] = useState<string[]>([]);

  const build = useMutation(
    api.logistics.admin.getPreAdviceFile.mutationOptions({
      onSuccess: (result) => {
        setProblems(result.problems);
        if (!result.xml) return;
        downloadVisionFile({ fileName: result.fileName, xml: result.xml });
        toast.success(`${result.fileName} downloaded for ${shipmentNumber}.`);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  const set = (key: keyof typeof supplier) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setSupplier((current) => ({ ...current, [key]: event.target.value }));

  return (
    <div className="border-border-muted bg-surface-primary space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-text-primary text-sm font-semibold">Coterie Vaults pre-advice</p>
          <p className="text-text-muted text-xs">
            Tells the UK bond what is coming, reference <span className="font-mono">{shipmentNumber}</span>.
          </p>
        </div>
        {!open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="border-border-muted text-text-primary inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
          >
            <IconFileCode size={14} />
            Pre-advice file
          </button>
        )}
      </div>
      {open && (
        <>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={label}>
              What is arriving
              <select className={field} value={type} onChange={(event) => setType(event.target.value as typeof type)}>
                {TYPES.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={label}>
              Expected at Coterie
              <input type="date" className={field} value={expected} onChange={(event) => setExpected(event.target.value)} />
            </label>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className={label}>
              Supplier
              <input className={field} value={supplier.name} onChange={set('name')} maxLength={50} />
            </label>
            <label className={label}>
              Supplier contact
              <input className={field} value={supplier.contactName} onChange={set('contactName')} maxLength={50} />
            </label>
            <label className={label}>
              Street
              <input className={field} value={supplier.line1} onChange={set('line1')} maxLength={50} />
            </label>
            <div className="grid grid-cols-[1fr_6rem_4rem] gap-2">
              <label className={label}>
                Town
                <input className={field} value={supplier.town} onChange={set('town')} maxLength={50} />
              </label>
              <label className={label}>
                Postcode
                <input className={field} value={supplier.postcode} onChange={set('postcode')} maxLength={15} />
              </label>
              <label className={label}>
                Country
                <input className={`${field} uppercase`} value={supplier.country} onChange={set('country')} maxLength={2} />
              </label>
            </div>
            <label className={label}>
              Supplier phone, with country code (optional)
              <input className={field} value={supplier.phone} onChange={set('phone')} maxLength={30} />
            </label>
            <label className={label}>
              Haulier (optional)
              <input className={field} value={shipper} onChange={(event) => setShipper(event.target.value)} maxLength={50} />
            </label>
          </div>
          {problems.length > 0 && (
            <ul className="list-disc space-y-0.5 rounded-lg bg-red-50 px-6 py-2 text-xs text-red-800 dark:bg-red-500/10 dark:text-red-300">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="text-text-muted h-9 px-2 text-xs font-semibold">
              Cancel
            </button>
            <button
              type="button"
              disabled={build.isPending || !expected}
              onClick={() =>
                build.mutate({
                  shipmentId,
                  type,
                  expectedDeliveryDate: new Date(`${expected}T12:00:00Z`),
                  supplier: {
                    ...supplier,
                    country: supplier.country.toUpperCase(),
                    postcode: supplier.postcode || null,
                    phone: supplier.phone || null,
                    email: supplier.email || null,
                  },
                  shipperName: shipper || null,
                })
              }
              className="bg-text-primary text-surface-primary h-9 rounded-lg px-3.5 text-xs font-semibold disabled:opacity-40"
            >
              Download pre-advice
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default CoteriePreAdvice;
