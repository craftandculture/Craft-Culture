'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import useTRPC from '@/lib/trpc/browser';

/**
 * Every Payments change, wired to refresh the board afterwards
 */
const usePaymentMutations = () => {
  const api = useTRPC();
  const queryClient = useQueryClient();
  const opts = {
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: api.payments.getBoard.queryKey() }),
    onError: (error: { message: string }) => toast.error(error.message),
  };

  return {
    logAction: useMutation({ ...api.payments.logAction.mutationOptions(), ...opts }),
    addItem: useMutation({ ...api.payments.addItem.mutationOptions(), ...opts }),
    settleItem: useMutation({ ...api.payments.settleItem.mutationOptions(), ...opts }),
    refresh: useMutation({ ...api.payments.refresh.mutationOptions(), ...opts }),
  };
};

export default usePaymentMutations;
