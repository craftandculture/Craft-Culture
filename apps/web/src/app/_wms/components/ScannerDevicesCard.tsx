'use client';

import { formatDistanceToNow } from 'date-fns';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { toast } from 'sonner';

import Button from '@/app/_ui/components/Button/Button';
import ButtonContent from '@/app/_ui/components/Button/ButtonContent';
import Input from '@/app/_ui/components/Input/Input';
import Typography from '@/app/_ui/components/Typography/Typography';
import renameScanner from '@/app/_wms/actions/renameScanner';
import switchOffScanner from '@/app/_wms/actions/switchOffScanner';
import type { WarehouseDevice } from '@/app/_wms/utils/warehouseDevices';

export interface ScannerDevicesCardProps {
  devices: WarehouseDevice[];
}

const ago = (iso: string) =>
  formatDistanceToNow(new Date(iso), { addSuffix: true });

/** A short guess at the device from its browser string */
const describeAgent = (userAgent: string | null) => {
  if (!userAgent) return null;
  const model = /Android [\d.]+; ([^)]+?)(?: Build|\))/.exec(userAgent)?.[1];
  if (model) return model;
  if (/iPhone|iPad/.test(userAgent)) return 'iPhone / iPad';
  if (/Macintosh/.test(userAgent)) return 'Mac';
  if (/Windows/.test(userAgent)) return 'Windows PC';
  return null;
};

/**
 * Every warehouse scanner that has signed in, with Rename and Switch off
 *
 * @param props.devices - From listDevices
 */
const ScannerDevicesCard = ({ devices }: ScannerDevicesCardProps) => {
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);

  const active = devices.filter((device) => !device.revokedAt);
  const off = devices.filter((device) => device.revokedAt);

  const switchOff = async (id: string) => {
    setBusy(true);
    const { error } = await switchOffScanner(id);
    setBusy(false);
    setConfirming(null);
    if (error) {
      toast.error(error);
      return;
    }
    toast.success('Scanner switched off');
    router.refresh();
  };

  const saveName = async () => {
    if (!editing) return;
    setBusy(true);
    const { error } = await renameScanner(editing.id, editing.name);
    setBusy(false);
    if (error) {
      toast.error(error);
      return;
    }
    setEditing(null);
    router.refresh();
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Typography variant="headingSm">Warehouse scanners</Typography>
        <Typography variant="bodySm" colorRole="muted">
          Each scanner gets its own sign-in the first time it signs in. If one
          is lost, switch it off: it is signed out at once and the other
          scanners are not affected.
        </Typography>
      </div>

      {active.length === 0 ? (
        <Typography variant="bodySm" colorRole="muted">
          No scanner has signed in since this list started. Each one appears
          here the next time it signs in.
        </Typography>
      ) : (
        <ul className="divide-border-muted flex flex-col divide-y">
          {active.map((device) => {
            const agent = describeAgent(device.userAgent);
            return (
              <li
                key={device.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
              >
                <div className="flex min-w-0 flex-col gap-0.5">
                  {editing?.id === device.id ? (
                    <div className="flex gap-2">
                      <Input
                        value={editing.name}
                        maxLength={60}
                        onChange={(event) =>
                          setEditing({
                            id: device.id,
                            name: event.target.value,
                          })
                        }
                        aria-label="Scanner name"
                        className="max-w-56"
                      />
                      <Button
                        type="button"
                        size="sm"
                        onClick={saveName}
                        isDisabled={busy}
                      >
                        <ButtonContent isLoading={busy}>Save</ButtonContent>
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setEditing(null)}
                      >
                        <ButtonContent>Cancel</ButtonContent>
                      </Button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="text-left text-sm font-medium hover:underline"
                      onClick={() =>
                        setEditing({ id: device.id, name: device.name })
                      }
                      title="Rename"
                    >
                      {device.name}
                    </button>
                  )}
                  <Typography variant="bodyXs" colorRole="muted">
                    {[
                      agent,
                      `last used ${ago(device.lastSeenAt)}`,
                      `first signed in ${ago(device.createdAt)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </Typography>
                </div>
                {confirming === device.id ? (
                  <div className="flex items-center gap-2">
                    <Typography variant="bodyXs" colorRole="muted">
                      Signs it out now.
                    </Typography>
                    <Button
                      type="button"
                      size="sm"
                      colorRole="danger"
                      onClick={() => switchOff(device.id)}
                      isDisabled={busy}
                    >
                      <ButtonContent isLoading={busy}>Switch off</ButtonContent>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirming(null)}
                    >
                      <ButtonContent>Cancel</ButtonContent>
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setConfirming(device.id)}
                  >
                    <ButtonContent>Switch off</ButtonContent>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {off.length > 0 && (
        <details className="text-sm">
          <summary className="text-text-muted cursor-pointer">
            Switched off ({off.length})
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {off.map((device) => (
              <li key={device.id} className="text-text-muted">
                {device.name}: switched off {ago(device.revokedAt!)}
                {device.revokedBy ? ` by ${device.revokedBy}` : ''}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
};

export default ScannerDevicesCard;
