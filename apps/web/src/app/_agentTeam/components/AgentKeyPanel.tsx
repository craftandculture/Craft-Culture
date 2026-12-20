'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { format } from 'date-fns';
import { useState } from 'react';
import { toast } from 'sonner';

import Button from '@/app/_ui/components/Button/Button';
import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import useTRPC from '@/lib/trpc/browser';

/**
 * Agent key box on Admin › Agents: make the key the agent team's Claude
 * routines use, see when each key was last used, and revoke one
 *
 * The new key is shown once, here, to copy into the routines' environment as
 * CC_AGENT_KEY. Only its hash is stored. Staff admins only.
 */
const AgentKeyPanel = () => {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const [newKey, setNewKey] = useState<string | null>(null);
  const keysQuery = api.agentTeam.getKeys.queryOptions();
  const { data: keys } = useQuery({ ...keysQuery, retry: false });
  const refresh = () => queryClient.invalidateQueries({ queryKey: keysQuery.queryKey });
  const onError = (e: { message: string }) => toast.error(e.message);

  const create = useMutation({
    ...api.agentTeam.createKey.mutationOptions(),
    onSuccess: (result) => {
      setNewKey(result.key);
      void refresh();
    },
    onError,
  });
  const revoke = useMutation({ ...api.agentTeam.revokeKey.mutationOptions(), onSuccess: () => void refresh(), onError });

  if (!keys) return null;

  return (
    <Card>
      <CardContent className="space-y-3 p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-[15px] font-bold">Agent key</p>
            <p className="text-[12px] text-text-muted">
              The key the agent team&apos;s Claude routines use to read the brief and report to Home. It can read
              payments, low stock, tasks and the price list, and add reports and tasks. It cannot change orders,
              prices or stock.
            </p>
          </div>
          <Button colorRole="brand" size="sm" onClick={() => create.mutate()} isDisabled={create.isPending}>
            Make a new key
          </Button>
        </div>

        {newKey && (
          <div className="space-y-2 rounded-md border border-border-muted p-3">
            <p className="text-[12px] font-semibold">Copy this key now. It will not be shown again.</p>
            <code className="block break-all rounded bg-surface-secondary p-2 text-[12px]">{newKey}</code>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(newKey);
                  toast.success('Copied');
                }}
              >
                Copy
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setNewKey(null)}>
                Done
              </Button>
            </div>
          </div>
        )}

        {keys.length > 0 && (
          <div className="divide-y divide-border-muted border-t border-border-muted text-[12px]">
            {keys.map((k) => (
              <div key={k.id} className="flex items-center justify-between gap-3 py-2">
                <span className="font-mono">{k.keyPrefix}…</span>
                <span className="text-text-muted">
                  Made {format(new Date(k.createdAt), 'd MMM yyyy')} ·{' '}
                  {k.lastUsedAt ? `last used ${format(new Date(k.lastUsedAt), 'd MMM, HH:mm')}` : 'never used'}
                </span>
                {k.isRevoked ? (
                  <span className="text-text-muted">Revoked</span>
                ) : (
                  <Button size="xs" variant="outline" onClick={() => revoke.mutate({ id: k.id })} isDisabled={revoke.isPending}>
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

export default AgentKeyPanel;
