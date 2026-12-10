'use client';

import { IconFileCode } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';

import useTRPC from '@/lib/trpc/browser';

import downloadVisionFile from '../utils/downloadVisionFile';
import { readRemembered, writeRemembered } from '../utils/rememberedFields';

interface Address {
  name: string;
  line1: string;
  line2: string;
  town: string;
  postcode: string;
  country: string;
}

const REMEMBER_KEY = 'coterie-export-order';

const DEFAULTS = {
  exporter: { name: '', line1: '', line2: '', town: '', postcode: '', country: 'GB' } as Address,
  consignee: { name: 'Craft & Culture FZE', line1: '', line2: '', town: 'Ras Al Khaimah', postcode: '', country: 'AE' } as Address,
  contactName: '',
  contactPhone: '',
};

const field = 'border-border-muted bg-surface-primary mt-1 h-9 w-full rounded-lg border px-2.5 text-sm';
const label = 'text-text-muted text-[11px] font-semibold';

interface AddressFieldsProps {
  title: string;
  value: Address;
  onChange: (next: Address) => void;
}

const AddressFields = ({ title, value, onChange }: AddressFieldsProps) => {
  const set = (key: keyof Address) => (event: React.ChangeEvent<HTMLInputElement>) =>
    onChange({ ...value, [key]: event.target.value });
  return (
    <fieldset className="space-y-2">
      <legend className="text-text-primary text-xs font-semibold">{title}</legend>
      <label className={`${label} block`}>
        Name
        <input className={field} value={value.name} onChange={set('name')} maxLength={50} />
      </label>
      <label className={`${label} block`}>
        Street
        <input className={field} value={value.line1} onChange={set('line1')} maxLength={50} />
      </label>
      <div className="grid grid-cols-[1fr_7rem_4rem] gap-2">
        <label className={label}>
          Town
          <input className={field} value={value.town} onChange={set('town')} maxLength={50} />
        </label>
        <label className={label}>
          Postcode
          <input className={field} value={value.postcode} onChange={set('postcode')} maxLength={15} />
        </label>
        <label className={label}>
          Country
          <input className={`${field} uppercase`} value={value.country} onChange={set('country')} maxLength={2} />
        </label>
      </div>
    </fieldset>
  );
};

interface CoterieExportOrderProps {
  moveId: string;
  moveNumber: string;
}

/**
 * The Coterie Vaults export order for a UK move, as a Vision XML file
 *
 * Asks only for what changes per collection (who collects, the vehicle, when)
 * and remembers the forwarder and consignee addresses from last time. Problems
 * are listed together so the order can be fixed in one pass. Download only
 * until Coterie's API is live.
 */
const CoterieExportOrder = ({ moveId, moveNumber }: CoterieExportOrderProps) => {
  const api = useTRPC();
  const [open, setOpen] = useState(false);
  const [saved] = useState(() => readRemembered(REMEMBER_KEY, DEFAULTS));
  const [exporter, setExporter] = useState(saved.exporter);
  const [consignee, setConsignee] = useState(saved.consignee);
  const [contactName, setContactName] = useState(saved.contactName);
  const [contactPhone, setContactPhone] = useState(saved.contactPhone);
  const [by, setBy] = useState(saved.exporter.name);
  const [vehicle, setVehicle] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('08:00');
  const [problems, setProblems] = useState<string[]>([]);

  const build = useMutation(
    api.cellar.admin.getUkMoveOrderFile.mutationOptions({
      onSuccess: (result) => {
        setProblems(result.problems);
        if (!result.xml) return;
        writeRemembered(REMEMBER_KEY, { exporter, consignee, contactName, contactPhone });
        downloadVisionFile({ fileName: result.fileName, xml: result.xml });
        toast.success(`${result.fileName} downloaded for ${moveNumber}.`);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  const toAddress = (address: Address) => ({
    ...address,
    line2: address.line2 || null,
    postcode: address.postcode || null,
    country: address.country.toUpperCase(),
  });

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="border-border-muted text-text-primary inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-xs font-semibold"
      >
        <IconFileCode size={14} />
        Coterie order file
      </button>
    );
  }

  return (
    <div className="border-border-muted bg-surface-primary w-full space-y-3 rounded-xl border p-3">
      <p className="text-text-muted text-xs leading-5">
        Export order for Coterie Vaults (Vision XML). Each line is picked by rotation from the member&apos;s reserve and
        valued from the UK holdings.
      </p>
      <div className="grid gap-4 md:grid-cols-2">
        <AddressFields title="Forwarder arranging the export" value={exporter} onChange={setExporter} />
        <AddressFields title="Consignee (buyer)" value={consignee} onChange={setConsignee} />
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <label className={label}>
          Collected by
          <input className={field} value={by} onChange={(event) => setBy(event.target.value)} maxLength={50} />
        </label>
        <label className={label}>
          Vehicle registration
          <input className={`${field} uppercase`} value={vehicle} onChange={(event) => setVehicle(event.target.value)} maxLength={15} />
        </label>
        <label className={label}>
          Collection date
          <input type="date" className={field} value={date} onChange={(event) => setDate(event.target.value)} />
        </label>
        <label className={label}>
          Time
          <input type="time" className={field} value={time} onChange={(event) => setTime(event.target.value)} />
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className={label}>
          Our contact
          <input className={field} value={contactName} onChange={(event) => setContactName(event.target.value)} maxLength={50} />
        </label>
        <label className={label}>
          Contact phone, with country code
          <input className={field} value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} maxLength={30} />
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
          disabled={build.isPending || !date}
          onClick={() =>
            build.mutate({
              moveId,
              exporter: toAddress(exporter),
              consignee: toAddress(consignee),
              collection: { by, vehicleRegistration: vehicle, date: new Date(`${date}T12:00:00Z`), time },
              contactName: contactName || null,
              contactPhone: contactPhone || null,
            })
          }
          className="bg-text-primary text-surface-primary h-9 rounded-lg px-3.5 text-xs font-semibold disabled:opacity-40"
        >
          Download order file
        </button>
      </div>
    </div>
  );
};

export default CoterieExportOrder;
