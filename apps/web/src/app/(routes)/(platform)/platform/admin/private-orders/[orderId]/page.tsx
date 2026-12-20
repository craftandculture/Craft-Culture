'use client';

import {
  IconAlertCircle,
  IconBuilding,
  IconBuildingWarehouse,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCreditCard,
  IconEdit,
  IconHistory,
  IconLoader2,
  IconNotes,
  IconPlus,
  IconPrinter,
  IconReceipt2,
  IconRefresh,
  IconTrash,
  IconTruck,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Image from 'next/image';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Fragment, useEffect, useState } from 'react';
import { toast } from 'sonner';

import AdminPageHeader from '@/app/_admin/components/AdminPageHeader';
import OrderCoverage from '@/app/_buying/components/OrderCoverage';
import LwinLookup from '@/app/_lwin/components/LwinLookup';
import isUsableLwin18 from '@/app/_lwin/utils/isUsableLwin18';
import OrderClientCard from '@/app/_privateClientContacts/components/OrderClientCard';
import ActivityTimeline from '@/app/_privateClientOrders/components/ActivityTimeline';
import OrderAttentionPanel from '@/app/_privateClientOrders/components/admin/OrderAttentionPanel';
import OrderCompletionCard from '@/app/_privateClientOrders/components/admin/OrderCompletionCard';
import OrderSectionNav from '@/app/_privateClientOrders/components/admin/OrderSectionNav';
import ClientPriceInput from '@/app/_privateClientOrders/components/ClientPriceInput';
import CloneOrderDialog from '@/app/_privateClientOrders/components/CloneOrderDialog';
import DistributorSkuCard from '@/app/_privateClientOrders/components/DistributorSkuCard';
import DocumentUpload from '@/app/_privateClientOrders/components/DocumentUpload';
import ManualInvoicingCard from '@/app/_privateClientOrders/components/ManualInvoicingCard';
import OrderNoteComposer from '@/app/_privateClientOrders/components/OrderNoteComposer';
import PaymentTracker from '@/app/_privateClientOrders/components/PaymentTracker';
import PrivateOrderStatusBadge from '@/app/_privateClientOrders/components/PrivateOrderStatusBadge';
import StockIdentificationSection from '@/app/_privateClientOrders/components/StockIdentificationSection';
import StockManagementSection from '@/app/_privateClientOrders/components/StockManagementSection';
import SubscriptionBoxPicker from '@/app/_privateClientOrders/components/SubscriptionBoxPicker';
import ZohoSalesOrderButton from '@/app/_privateClientOrders/components/ZohoSalesOrderButton';
import describePcoLine from '@/app/_privateClientOrders/utils/describePcoLine';
import pcoLineBottles from '@/app/_privateClientOrders/utils/pcoLineBottles';
import { pcoListNeighbours } from '@/app/_privateClientOrders/utils/pcoListOrder';
import isRoutinePcoTransition from '@/app/_privateClientOrders/utils/pcoStatusTransitions';
import summarisePcoQuantities from '@/app/_privateClientOrders/utils/summarisePcoQuantities';
import MakeJobButton from '@/app/_teamTasks/components/MakeJobButton';
import Button from '@/app/_ui/components/Button/Button';
import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import CollapsibleSection from '@/app/_ui/components/Collapsible/CollapsibleSection';
import useConfirmDialog from '@/app/_ui/components/ConfirmDialog/useConfirmDialog';
import Divider from '@/app/_ui/components/Divider/Divider';
import Icon from '@/app/_ui/components/Icon/Icon';
import Input from '@/app/_ui/components/Input/Input';
import MobileCard from '@/app/_ui/components/MobileCard/MobileCard';
import MobileCardList from '@/app/_ui/components/MobileCard/MobileCardList';
import Select from '@/app/_ui/components/Select/Select';
import SelectContent from '@/app/_ui/components/Select/SelectContent';
import SelectItem from '@/app/_ui/components/Select/SelectItem';
import SelectTrigger from '@/app/_ui/components/Select/SelectTrigger';
import SelectValue from '@/app/_ui/components/Select/SelectValue';
import Switch from '@/app/_ui/components/Switch/Switch';
import Typography from '@/app/_ui/components/Typography/Typography';
import usePrintPcoLabels from '@/app/_wms/hooks/usePrintPcoLabels';
import PrinterProvider from '@/app/_wms/providers/PrinterProvider';
import OrderChain from '@/app/_zohoSalesOrders/components/OrderChain';
import type { PrivateClientOrder } from '@/database/schema';
import USD_TO_AED from '@/lib/currency/usdToAed';
import useTRPC, { useTRPCClient } from '@/lib/trpc/browser';
import fileHref from '@/utils/fileHref';

type Currency = 'USD' | 'AED';

/** Default UAE exchange rate for AED/USD conversion */

/**
 * Format a price value with currency
 */
/** The order page's sections, in page order, for the jump bar */
const ORDER_SECTIONS = [
  { id: 'pco-line-items', label: 'Lines' },
  { id: 'pco-stock', label: 'Stock' },
  { id: 'pco-invoicing', label: 'Manual invoicing' },
  { id: 'pco-details', label: 'Pricing & parties' },
  { id: 'pco-payment', label: 'Payment & documents' },
  { id: 'pco-notes', label: 'Notes' },
  { id: 'pco-activity', label: 'Activity' },
];

/** Stages where the pricing and the parties are still being worked on */
const REVIEW_STATUSES = ['draft', 'submitted', 'under_cc_review', 'revision_requested', 'cc_approved'];

/** Stages where money is being collected or settled */
const PAYMENT_STATUSES = [
  'awaiting_client_payment',
  'awaiting_payment_verification',
  'client_paid',
  'awaiting_distributor_payment',
  'awaiting_partner_payment',
];

const formatCurrencyValue = (amount: number, currency: Currency) => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
};

type OrderStatus = PrivateClientOrder['status'];

// Statuses that allow distributor assignment
const DISTRIBUTOR_ASSIGNABLE_STATUSES: OrderStatus[] = [
  'cc_approved',
  'awaiting_client_payment',
  'client_paid',
];

// Statuses where admin cannot edit items
const NON_EDITABLE_STATUSES: OrderStatus[] = ['delivered', 'cancelled'];

const statusOptions: { value: OrderStatus; label: string }[] = [
  { value: 'draft', label: 'Draft' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'under_cc_review', label: 'Under Review' },
  { value: 'revision_requested', label: 'Revision Requested' },
  { value: 'cc_approved', label: 'Approved' },
  { value: 'awaiting_partner_verification', label: 'Awaiting Partner Verification' },
  { value: 'awaiting_distributor_verification', label: 'Awaiting Distributor Verification' },
  { value: 'verification_suspended', label: 'Verification Suspended' },
  { value: 'awaiting_client_payment', label: 'Awaiting Client Payment' },
  { value: 'client_paid', label: 'Client Paid' },
  { value: 'awaiting_distributor_payment', label: 'Awaiting Distributor Payment' },
  { value: 'distributor_paid', label: 'Distributor Paid' },
  { value: 'awaiting_partner_payment', label: 'Awaiting Partner Payment' },
  { value: 'partner_paid', label: 'Partner Paid' },
  { value: 'stock_in_transit', label: 'Stock In Transit' },
  { value: 'with_distributor', label: 'With Distributor' },
  { value: 'out_for_delivery', label: 'Out for Delivery' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
];

interface EditingItem {
  id: string;
  productName: string;
  producer: string;
  vintage: string;
  quantity: number;
  pricePerCaseUsd: number;
}

interface NewItem {
  productName: string;
  producer: string;
  vintage: string;
  bottleSize: string;
  caseConfig: number;
  quantity: number;
  pricePerCaseUsd: number;
  /*
    The wine's code, when the line was chosen from stock.

    A line typed by hand has none, and without one the order cannot raise a
    Zoho sales order — "No LWIN on 1 line". The add row offered only free text,
    so every wine a client asked for that was not already on the order arrived
    code-less and blocked it.
  */
  lwin: string;
}

/**
 * Admin detail view for a single private client order
 *
 * Shows full order details including line items with inline editing.
 */
type ResetTargetStatus = 'awaiting_partner_verification' | 'awaiting_distributor_verification' | 'awaiting_client_payment';

const resetTargetOptions: { value: ResetTargetStatus; label: string; description: string }[] = [
  { value: 'awaiting_partner_verification', label: 'Partner Verification', description: 'Restart from partner verification' },
  { value: 'awaiting_distributor_verification', label: 'Distributor Verification', description: 'Skip to distributor verification' },
  { value: 'awaiting_client_payment', label: 'Awaiting Payment', description: 'Skip verification, proceed to payment' },
];

const AdminPrivateOrderDetailPage = () => {
  const params = useParams();
  const router = useRouter();
  const orderId = params.orderId as string;
  const api = useTRPC();
  const { confirm, confirmDialog } = useConfirmDialog();
  const trpcClient = useTRPCClient();
  const queryClient = useQueryClient();
  const { printLabels, isPrinting } = usePrintPcoLabels();
  const [isUpdating, setIsUpdating] = useState(false);
  const [isAssigningDistributor, setIsAssigningDistributor] = useState(false);
  const [editingItem, setEditingItem] = useState<EditingItem | null>(null);
  /*
    The line whose LWIN is being set. Partner lines arrive without one — they
    order from a catalogue keyed by sheet row, not by wine — and C&C gives it.
  */
  const [codingItemId, setCodingItemId] = useState<string | null>(null);
  const [isAddingItem, setIsAddingItem] = useState(false);
  const [newItem, setNewItem] = useState<NewItem>({
    productName: '',
    producer: '',
    vintage: '',
    bottleSize: '750ml',
    caseConfig: 12,
    quantity: 1,
    pricePerCaseUsd: 0,
    lwin: '',
  });
  const [stockQuery, setStockQuery] = useState('');
  const [currency, setCurrency] = useState<Currency>('USD');
  const [resetTarget, setResetTarget] = useState<ResetTargetStatus>('awaiting_distributor_verification');
  const [showDeliveryPhoto, setShowDeliveryPhoto] = useState(false);
  const [activityFilter, setActivityFilter] = useState<'all' | 'partner' | 'distributor' | 'admin'>('all');
  const [partnerPaymentRef, setPartnerPaymentRef] = useState('');
  const [distributorPaymentRef, setDistributorPaymentRef] = useState('');
  // The orders either side of this one on the list it was opened from
  const [neighbours, setNeighbours] = useState<ReturnType<typeof pcoListNeighbours>>(null);

  useEffect(() => {
    setNeighbours(pcoListNeighbours(orderId));
  }, [orderId]);


  // Fetch order details
  const {
    data: order,
    isLoading,
    refetch,
  } = useQuery({
    ...api.privateClientOrders.adminGetOne.queryOptions({ id: orderId }),
    enabled: !!orderId,
  });

  // Fetch available distributors
  const { data: distributors = [] } = useQuery({
    ...api.partners.getMany.queryOptions({ type: 'distributor', status: 'active' }),
  });

  // Update status mutation
  const { mutate: updateStatus } = useMutation(
    api.privateClientOrders.adminUpdateStatus.mutationOptions({
      onSuccess: () => {
        toast.success('Order status updated');
        setIsUpdating(false);
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message || 'Failed to update status');
        setIsUpdating(false);
      },
    }),
  );

  // Assign distributor mutation
  const { mutate: assignDistributor } = useMutation(
    api.privateClientOrders.adminAssignDistributor.mutationOptions({
      onSuccess: () => {
        toast.success('Distributor assigned');
        setIsAssigningDistributor(false);
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message || 'Failed to assign distributor');
        setIsAssigningDistributor(false);
      },
    }),
  );

  /* This order's own rates while they are being overridden, as typed */
  const [rateDraft, setRateDraft] = useState<Record<
    | 'ccMarginPercent'
    | 'importDutyPercent'
    | 'transferCostPercent'
    | 'distributorMarginPercent'
    | 'vatPercent'
    | 'handlingPerBottleUsd',
    string
  > | null>(null);

  const { mutate: setRates, isPending: isSavingRates } = useMutation(
    api.privateClientOrders.adminSetPricing.mutationOptions({
      onSuccess: (result) => {
        toast.success(result.mode === 'standard' ? 'Back on standard rates' : 'Rates saved and totals recalculated');
        setRateDraft(null);
        void refetch();
      },
      onError: (error) => toast.error(error.message || 'Failed to save rates'),
    }),
  );

  const { mutate: setClientOwnsWine, isPending: isSettingOwnership } = useMutation(
    api.privateClientOrders.adminSetClientOwnsWine.mutationOptions({
      onSuccess: (result) => {
        toast.success(
          result.orderKind === 'owner_delivery'
            ? 'Marked as the client owning the wine. Totals recalculated.'
            : 'Marked as a sale. Totals recalculated.',
        );
        void refetch();
      },
      onError: (error) => toast.error(error.message || 'Failed to change who owns the wine'),
    }),
  );

  /* The note being edited, and its draft text */
  const [editingNote, setEditingNote] = useState<{
    key: 'partnerNotes' | 'deliveryNotes' | 'partnerReference';
    text: string;
  } | null>(null);

  const { mutate: saveNotes, isPending: isSavingNotes } = useMutation(
    api.privateClientOrders.adminUpdateNotes.mutationOptions({
      onSuccess: (result) => {
        toast.success(result.changed ? 'Notes saved' : 'Nothing changed');
        setEditingNote(null);
        void refetch();
      },
      onError: (error) => toast.error(error.message || 'Failed to save notes'),
    }),
  );

  // Update item mutation
  const { mutate: updateItem, isPending: isUpdatingItem } = useMutation(
    api.privateClientOrders.adminUpdateItem.mutationOptions({
      onSuccess: (result) => {
        toast.success('Item updated');
        /* Setting a LWIN on an already-raised line also corrects Zoho — say how that went */
        if (result.zohoRepair?.status === 'repaired') toast.success(result.zohoRepair.message);
        else if (result.zohoRepair) toast.warning(result.zohoRepair.message);
        setEditingItem(null);
        setCodingItemId(null);
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message || 'Failed to update item');
      },
    }),
  );

  /*
    Codes every line from the stock it will be picked from. The warehouse
    already holds these wines under the codes picking, pricing and Zoho know;
    taking them from there is what keeps one wine to one code.
  */
  const { mutate: matchStockLwins, isPending: isMatchingStock } = useMutation(
    api.privateClientOrders.adminMatchStockLwins.mutationOptions({
      onSuccess: (result) => {
        if (result.matched.length > 0) {
          toast.success(`Coded from stock: ${result.matched.join('; ')}`);
        }
        if (result.unmatched.length > 0) {
          toast.warning(
            `No clear stock match for ${result.unmatched.join('; ')} — use Set LWIN.`,
          );
        }
        if (result.matched.length === 0 && result.unmatched.length === 0) {
          toast.success('Every line already carries a code held in stock');
        }
        for (const note of result.zohoNotes) toast.warning(note);
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message || 'Failed to match lines to stock');
      },
    }),
  );

  // Remove item mutation
  const { mutate: removeItem, isPending: isRemovingItem } = useMutation(
    api.privateClientOrders.adminRemoveItem.mutationOptions({
      onSuccess: () => {
        toast.success('Item removed');
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message || 'Failed to remove item');
      },
    }),
  );

  // Add item mutation
  const { mutate: addItem, isPending: isAddingItemPending } = useMutation(
    api.privateClientOrders.adminAddItem.mutationOptions({
      onSuccess: () => {
        toast.success('Item added');
        setIsAddingItem(false);
        setStockQuery('');
        setNewItem({
          productName: '',
          producer: '',
          vintage: '',
          bottleSize: '750ml',
          caseConfig: 12,
          quantity: 1,
          pricePerCaseUsd: 0,
          lwin: '',
        });
        void refetch();
      },
      onError: (error) => {
        toast.error(error.message || 'Failed to add item');
      },
    }),
  );

  // Reset verification mutation (for suspended orders)
  const { mutate: resetVerification, isPending: isResetting } = useMutation({
    mutationFn: ({ targetStatus, notes }: { targetStatus: ResetTargetStatus; notes?: string }) =>
      trpcClient.privateClientOrders.adminResetVerification.mutate({
        orderId,
        targetStatus,
        notes,
      }),
    onSuccess: () => {
      toast.success('Order reset successfully. Verification flow resumed.');
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['privateClientOrders'] });
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to reset order');
    },
  });

  // Delete order mutation (admin only, for draft/cancelled orders)
  const { mutate: deleteOrder, isPending: isDeleting } = useMutation({
    mutationFn: () => trpcClient.privateClientOrders.adminDelete.mutate({ orderId }),
    onSuccess: (data) => {
      toast.success(`Order ${data.orderNumber} deleted`);
      void queryClient.invalidateQueries({ queryKey: ['privateClientOrders'] });
      // Redirect to orders list
      router.push('/platform/admin/private-orders');
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to delete order');
    },
  });

  // Confirm distributor payment received (distributor paid C&C)
  const { mutate: confirmDistributorPayment, isPending: isConfirmingDistributorPayment } = useMutation({
    mutationFn: ({ reference, paidOn }: { reference?: string; paidOn?: string }) =>
      trpcClient.privateClientOrders.confirmPayment.mutate({
        orderId,
        paymentStage: 'distributor',
        reference,
        paidOn,
      }),
    onSuccess: () => {
      toast.success('Distributor payment confirmed');
      setDistributorPaymentRef('');
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['privateClientOrders'] });
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to confirm payment');
    },
  });

  // Mark partner paid mutation (C&C pays wine partner)
  const { mutate: markPartnerPaid, isPending: isMarkingPartnerPaid } = useMutation({
    mutationFn: ({ reference, paidOn }: { reference?: string; paidOn?: string }) =>
      trpcClient.privateClientOrders.adminMarkPartnerPaid.mutate({
        orderId,
        reference,
        paidOn,
      }),
    onSuccess: () => {
      toast.success('Partner payment recorded');
      setPartnerPaymentRef('');
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['privateClientOrders'] });
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to record payment');
    },
  });

  // Correct a recorded payment's day and reference
  const { mutate: editPaymentRecord, isPending: isEditingPayment } = useMutation({
    mutationFn: ({ stage, paidOn, reference }: { stage: 'distributor' | 'partner'; paidOn: string; reference: string }) =>
      trpcClient.privateClientOrders.adminEditPaymentRecord.mutate({ orderId, stage, paidOn, reference }),
    onSuccess: () => {
      toast.success('Payment updated');
      void refetch();
      void queryClient.invalidateQueries({ queryKey: ['privateClientOrders'] });
    },
    onError: (error) => {
      toast.error(error.message || 'Failed to update the payment');
    },
  });

  // A status change is never one click: routine steps are confirmed, and a
  // jump outside the normal steps is confirmed as a correction
  const handleStatusChange = async (newStatus: OrderStatus) => {
    if (!order || newStatus === order.status) return;
    const label = statusOptions.find((opt) => opt.value === newStatus)?.label ?? newStatus;
    const routine = isRoutinePcoTransition(order.status, newStatus);
    const question = routine
      ? `Change this order to "${label}"?`
      : `Moving this order to "${label}" skips or reverses the normal steps. Make this correction?`;
    if (
      !(await confirm({
        title: routine ? 'Change order status?' : 'Make this correction?',
        description: question,
        confirmLabel: routine ? 'Change status' : 'Make correction',
      }))
    )
      return;
    setIsUpdating(true);
    updateStatus({ orderId, status: newStatus, override: routine ? undefined : true });
  };

  const handleDistributorAssign = (distributorId: string) => {
    setIsAssigningDistributor(true);
    assignDistributor({ orderId, distributorId });
  };

  const handleEditItem = (item: {
    id: string;
    productName: string;
    producer: string | null;
    vintage: string | null;
    quantity: number;
    pricePerCaseUsd: string | number;
  }) => {
    setEditingItem({
      id: item.id,
      productName: item.productName,
      producer: item.producer ?? '',
      vintage: item.vintage ?? '',
      quantity: item.quantity,
      pricePerCaseUsd: Number(item.pricePerCaseUsd),
    });
  };

  const handleSaveItem = () => {
    if (!editingItem) return;
    // A cleared price field reads as 0; never save a line at no price by accident
    if (!Number.isFinite(editingItem.pricePerCaseUsd) || editingItem.pricePerCaseUsd <= 0) {
      toast.error('Price must be greater than 0');
      return;
    }
    if (!Number.isFinite(editingItem.quantity) || editingItem.quantity < 1) {
      toast.error('Quantity must be at least 1');
      return;
    }
    updateItem({
      itemId: editingItem.id,
      productName: editingItem.productName,
      producer: editingItem.producer || undefined,
      vintage: editingItem.vintage || undefined,
      quantity: editingItem.quantity,
      pricePerCaseUsd: editingItem.pricePerCaseUsd,
    });
  };

  const handleRemoveItem = async (itemId: string) => {
    if (
      await confirm({
        title: 'Remove this line?',
        description: 'The line is taken off the order.',
        confirmLabel: 'Remove line',
        tone: 'danger',
      })
    ) {
      removeItem({ itemId });
    }
  };

  const handleAddItem = () => {
    if (!newItem.productName.trim()) {
      toast.error('Product name is required');
      return;
    }
    if (newItem.pricePerCaseUsd <= 0) {
      toast.error('Price must be greater than 0');
      return;
    }
    addItem({
      orderId,
      productName: newItem.productName,
      producer: newItem.producer || undefined,
      vintage: newItem.vintage || undefined,
      bottleSize: newItem.bottleSize || undefined,
      caseConfig: newItem.caseConfig,
      quantity: newItem.quantity,
      pricePerCaseUsd: newItem.pricePerCaseUsd,
      lwin: newItem.lwin || undefined,
      source: newItem.lwin ? 'cc_inventory' : 'manual',
    });
  };

  /*
    Stock matching what is being typed into the add row, landed or in transit.

    Searching only after three characters keeps this off every keystroke of a
    long Burgundy name, and the row stays free text so a wine we genuinely do
    not hold can still be entered — it just will not carry a code.
  */
  const { data: stockMatches } = useQuery({
    ...api.privateClientOrders.adminWmsStock.queryOptions({
      search: stockQuery.trim(),
      limit: 8,
    }),
    enabled: isAddingItem && stockQuery.trim().length >= 3,
  });

  const canAssignDistributor = order && DISTRIBUTOR_ASSIGNABLE_STATUSES.includes(order.status);
  const canEditItems = order && !NON_EDITABLE_STATUSES.includes(order.status);
  const canDelete = order && ['draft', 'cancelled'].includes(order.status);
  // A member's own wine going to them (a cellar release), not a sale to a client
  const isMemberDelivery = !!order?.cellarRelease || order?.orderKind === 'owner_delivery';

  const handleDeleteOrder = async () => {
    if (
      await confirm({
        title: `Delete order ${order?.orderNumber ?? ''}?`,
        description: 'The order is deleted permanently. This cannot be undone.',
        confirmLabel: 'Delete order',
        tone: 'danger',
      })
    ) {
      deleteOrder();
    }
  };

  const formatDate = (date: Date | null | undefined) => {
    if (!date) return '-';
    return new Date(date).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  };

  // Edits on this page that are not saved yet: a line being edited or added, an LWIN being set, a payment reference typed
  const hasUnsavedChanges =
    !!editingItem || isAddingItem || !!codingItemId || !!partnerPaymentRef.trim() || !!distributorPaymentRef.trim();

  /**
   * Open the previous or next order, asking first when this one has unsaved edits
   */
  const goToOrder = async (target: { id: string; orderNumber: string } | null) => {
    if (!target) return;
    if (
      hasUnsavedChanges &&
      !(await confirm({
        title: 'Leave without saving?',
        description: `You have unsaved changes on ${order?.orderNumber}. Leave without saving and open ${target.orderNumber}?`,
        confirmLabel: 'Leave without saving',
        tone: 'danger',
      }))
    ) {
      return;
    }
    router.push(`/platform/admin/private-orders/${target.id}`);
  };

  /**
   * Scroll to a section of this page, from the attention panel at the top
   */
  const jumpTo = (sectionId: string) => {
    document.getElementById(sectionId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // Close the full-size delivery photo with Escape, as any other overlay
  useEffect(() => {
    if (!showDeliveryPhoto) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setShowDeliveryPhoto(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showDeliveryPhoto]);

  if (isLoading) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex items-center justify-center p-12">
          <Icon icon={IconLoader2} className="animate-spin" colorRole="muted" size="lg" />
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="container mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <Card>
          <CardContent className="p-12 text-center">
            <Typography variant="headingSm" className="mb-2">
              Order Not Found
            </Typography>
            <Typography variant="bodyMd" colorRole="muted" className="mb-4">
              The order you&apos;re looking for doesn&apos;t exist or has been deleted.
            </Typography>
            <Button variant="outline" asChild>
              <Link href="/platform/admin/private-orders">Back to Orders</Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  // The rate saved on the order, so AED matches its proforma and the partner invoice
  const usdToAedRate = Number(order.usdToAedRate) || USD_TO_AED;

  /**
   * Convert amount to selected currency
   */
  const getAmount = (usdAmount: number | string | null | undefined) => {
    const amount = Number(usdAmount) || 0;
    return currency === 'USD' ? amount : amount * usdToAedRate;
  };

  /*
    A line's price is per unit it is sold in: per case, or per bottle for a
    single. The column says which when every line agrees; a mixed order says
    "Unit" and each price carries its own.
  */
  const lineUnits = new Set((order.items ?? []).map((item) => describePcoLine(item).unit));
  const isMixedUnits = lineUnits.size > 1;
  const priceUnitLabel = isMixedUnits ? 'Unit' : lineUnits.has('btl') ? 'Bottle' : 'Case';

  // Stock suggestions under the add row, once three characters are typed
  const showStockMatches =
    isAddingItem && stockQuery.trim().length >= 3 && !newItem.lwin && (stockMatches?.data.length ?? 0) > 0;


  return (
    <div className="container mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
      <div className="space-y-4">
        <AdminPageHeader
          title={order.orderNumber}
          crumbs={[{ label: 'Private Client Orders', href: '/platform/admin/private-orders' }]}
          description={
            <span className="inline-flex flex-wrap items-center gap-2">
              <PrivateOrderStatusBadge status={order.status} />
            {order.cellarRelease && (
              <Link
                href={`/platform/admin/cellar-releases?open=${order.cellarRelease.id}`}
                className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-900"
                title={`Member's own wine — bill only the delivery quote of $${order.cellarRelease.totalCostUsd?.toLocaleString() ?? 0}`}
              >
                From cellar release {order.cellarRelease.requestNumber}
              </Link>
            )}
            </span>
          }
          actions={
            <>
            {neighbours && neighbours.total > 1 && (
              <div className="flex items-center gap-0.5">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void goToOrder(neighbours.previous)}
                  isDisabled={!neighbours.previous}
                  aria-label={neighbours.previous ? `Previous order, ${neighbours.previous.orderNumber}` : 'No previous order'}
                  title={neighbours.previous ? `Previous: ${neighbours.previous.orderNumber}` : undefined}
                >
                  <Icon icon={IconChevronLeft} size="sm" />
                </Button>
                <Typography variant="bodyXs" colorRole="muted" className="tabular-nums">
                  {neighbours.position} of {neighbours.total}
                </Typography>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => void goToOrder(neighbours.next)}
                  isDisabled={!neighbours.next}
                  aria-label={neighbours.next ? `Next order, ${neighbours.next.orderNumber}` : 'No next order'}
                  title={neighbours.next ? `Next: ${neighbours.next.orderNumber}` : undefined}
                >
                  <Icon icon={IconChevronRight} size="sm" />
                </Button>
              </div>
            )}
            {/* Currency Toggle */}
            <div className="inline-flex items-center rounded-lg border border-border-muted bg-surface-secondary/50 p-0.5">
              <button
                type="button"
                onClick={() => setCurrency('USD')}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-all ${
                  currency === 'USD'
                    ? 'bg-background-primary text-text-primary shadow-sm'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                USD
              </button>
              <button
                type="button"
                onClick={() => setCurrency('AED')}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-all ${
                  currency === 'AED'
                    ? 'bg-background-primary text-text-primary shadow-sm'
                    : 'text-text-muted hover:text-text-primary'
                }`}
              >
                AED
              </button>
            </div>

            <Select
              value={order.status}
              onValueChange={(v) => void handleStatusChange(v as OrderStatus)}
              disabled={isUpdating}
            >
              {/* Wide enough for the longest status, "Awaiting Distributor Verification" */}
              <SelectTrigger className="w-full sm:w-auto sm:min-w-[17rem]" aria-label="Order status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {statusOptions.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {/* A member's own delivery is not something to copy to other clients */}
            {!isMemberDelivery && (
            <CloneOrderDialog
              audience="admin"
              orderId={order.id}
              orderNumber={order.orderNumber}
              partnerId={order.partnerId}
              clientId={order.clientId}
              subscriptionTier={order.subscriptionTier}
              subscriptionCaseSize={order.subscriptionCaseSize}
              subscriptionVariant={order.subscriptionVariant}
            />
            )}

            <ZohoSalesOrderButton
              orderId={order.id}
              zohoSalesOrderNumber={order.zohoSalesOrderNumber}
              hasSalesOrder={Boolean(order.zohoSalesOrderId)}
            />

            <MakeJobButton
              linkUrl={`/platform/admin/private-orders/${order.id}`}
              linkLabel={order.orderNumber}
              title={`${order.orderNumber} — ${order.clientName}`}
            />

            {/* Delete button - only for draft/cancelled orders */}
            {canDelete && (
              <Button
                variant="outline"
                colorRole="danger"
                size="sm"
                onClick={() => void handleDeleteOrder()}
                disabled={isDeleting}
              >
                <Icon icon={IconTrash} size="sm" />
                {isDeleting ? 'Deleting...' : 'Delete'}
              </Button>
            )}
            </>
          }
        />

        {/* What blocks the next step, first: no distributor, no SKU, uncoded lines, or who it waits on */}
        <OrderAttentionPanel order={order} onJump={jumpTo} />

        {/* Lines waiting for wine: which purchase covers each, and what nobody has bought yet */}
        <OrderCoverage pcoId={order.id} />

        {/*
          One tracker: the paperwork chain, with the two milestones only the
          order knows (client verified, client paid) slotted in. The status
          stepper above it described the same journey a second time. The
          distributor SKU is a line under it rather than a card of its own.
          Their labels are one short word; the tracker cuts long ones off.
        */}
        <Card id="pco-tracker" className="scroll-mt-20">
          <CardContent className="p-4">
            <OrderChain
              pcoId={order.id}
              extraSteps={[
                ...(order.distributor?.requiresClientVerification
                  ? [{ after: 'invoice' as const, key: 'verified', label: 'Verified', at: order.clientVerifiedAt ?? null, done: !!order.clientVerifiedAt }]
                  : []),
                { after: 'invoice' as const, key: 'paid', label: 'Paid', at: order.clientPaidAt ?? null, done: !!order.clientPaidAt },
              ]}
              footer={
                /* Shown on unassigned orders too, so the SKU can be recorded whenever it
                   is known; hidden only for a distributor that doesn't use SKUs. */
                (!order.distributor || order.distributor.requiresOrderSku) ? (
                  <DistributorSkuCard
                    compact
                    key={order.distributorSku ?? 'none'}
                    audience="admin"
                    orderId={order.id}
                    orderNumber={order.orderNumber}
                    status={order.status}
                    distributorName={order.distributor?.businessName ?? 'Distributor'}
                    sku={order.distributorSku}
                    source={order.distributorSkuSource}
                    distributorRef={order.distributorRef}
                    feedSku={order.feedBundle?.sku ?? null}
                  />
                ) : null
              }
            />
          </CardContent>
        </Card>

        {/* Which subscription box this order is — what the clone tool keys on */}
        {!isMemberDelivery && (
        <SubscriptionBoxPicker
          audience="admin"
          key={`${order.subscriptionTier}-${order.subscriptionCaseSize}-${order.subscriptionVariant}`}
          orderId={order.id}
          tier={order.subscriptionTier}
          caseSize={order.subscriptionCaseSize}
          variant={order.subscriptionVariant}
          clientTotalAed={order.totalUsd != null ? Number(order.totalUsd) * usdToAedRate : null}
        />
        )}

        {/* Order completion: delivered orders show it open, near the top */}
        {['delivered', 'distributor_paid'].includes(order.status) && (
          <OrderCompletionCard
            prominent
            order={order}
            distributorPaymentRef={distributorPaymentRef}
            onDistributorPaymentRefChange={setDistributorPaymentRef}
            onConfirmDistributorPayment={(paidOn) =>
              confirmDistributorPayment({ reference: distributorPaymentRef || undefined, paidOn })
            }
            isConfirmingDistributorPayment={isConfirmingDistributorPayment}
            partnerPaymentRef={partnerPaymentRef}
            onPartnerPaymentRefChange={setPartnerPaymentRef}
            onMarkPartnerPaid={(paidOn) => markPartnerPaid({ reference: partnerPaymentRef || undefined, paidOn })}
            isMarkingPartnerPaid={isMarkingPartnerPaid}
            onEditPayment={(stage, paidOn, reference) => editPaymentRecord({ stage, paidOn, reference })}
            isEditingPayment={isEditingPayment}
            onViewDeliveryPhoto={() => setShowDeliveryPhoto(true)}
            formatDate={formatDate}
          />
        )}

        {/* Stock Identification for Approval */}
        {['submitted', 'under_cc_review'].includes(order.status) && (
          <StockIdentificationSection
            order={order}
            onApproved={() => void refetch()}
          />
        )}

        {/* Admin Reset for Suspended Orders */}
        {order.status === 'verification_suspended' && (
          <Card className="border-2 border-fill-warning/50 bg-fill-warning/5">
            <CardContent className="p-6">
              <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
                <div className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full bg-fill-warning/20">
                  <Icon icon={IconAlertCircle} size="lg" className="text-fill-warning" />
                </div>
                <div className="flex-1">
                  <Typography variant="headingSm" className="mb-1">
                    Verification suspended
                  </Typography>
                  <Typography variant="bodySm" colorRole="muted">
                    This order is suspended because verification did not go through. Choose where it should
                    resume, then reset it.
                  </Typography>
                </div>
                <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                  <Select
                    value={resetTarget}
                    onValueChange={(v) => setResetTarget(v as ResetTargetStatus)}
                  >
                    <SelectTrigger className="w-full sm:w-[220px]" aria-label="Resume from">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {resetTargetOptions.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          <div className="flex flex-col">
                            <span>{opt.label}</span>
                            <span className="text-xs text-text-muted">{opt.description}</span>
                          </div>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    onClick={async () => {
                      const target = resetTargetOptions.find((opt) => opt.value === resetTarget)?.label ?? resetTarget;
                      if (await confirm({ title: `Reset ${order.orderNumber} to "${target}"?`, confirmLabel: 'Reset order' })) {
                        resetVerification({ targetStatus: resetTarget });
                      }
                    }}
                    disabled={isResetting}
                    colorRole="brand"
                  >
                    <Icon icon={isResetting ? IconLoader2 : IconRefresh} size="sm" className={isResetting ? 'animate-spin' : ''} />
                    <span className="ml-2">Reset Order</span>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        <OrderSectionNav sections={ORDER_SECTIONS} />

        {/* Line Items - Full Width, Primary Focus */}
        <Card id="pco-line-items" className="scroll-mt-20">
          <CardContent className="p-4">
            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <Typography variant="headingSm">
                  Line Items ({order.items?.length ?? 0})
                </Typography>
                {canEditItems && !isAddingItem && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAddingItem(true)}
                  >
                    <Icon icon={IconPlus} size="xs" />
                    <span className="ml-1">Add Item</span>
                  </Button>
                )}
                {canEditItems && order.items && order.items.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => matchStockLwins({ orderId })}
                    disabled={isMatchingStock}
                  >
                    <Icon
                      icon={isMatchingStock ? IconLoader2 : IconBuildingWarehouse}
                      size="xs"
                      className={isMatchingStock ? 'animate-spin' : ''}
                    />
                    <span className="ml-1">Match from stock</span>
                  </Button>
                )}
                {order.items && order.items.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void printLabels(order)}
                    disabled={isPrinting}
                  >
                    <Icon icon={isPrinting ? IconLoader2 : IconPrinter} size="xs" className={isPrinting ? 'animate-spin' : ''} />
                    <span className="ml-1">{isPrinting ? 'Printing...' : 'Print Labels'}</span>
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-4 text-sm text-text-muted">
                {/* Cases and single bottles counted apart: six singles are "6 bottles", not "6 cases" */}
                <span>{summarisePcoQuantities(order.items ?? [])}</span>
                <span className="font-semibold tabular-nums text-text-primary">
                  {formatCurrencyValue(getAmount(order.totalUsd), currency)}
                </span>
              </div>
            </div>

            {order.items && order.items.length > 0 ? (
              <>
              {/* Phones read the lines as cards; the table returns while a line is being added or edited */}
              <div
                className={`overflow-x-auto ${isAddingItem || editingItem || codingItemId ? '' : 'hidden md:block'} ${
                  showStockMatches ? 'pb-72' : ''
                }`}
              >
                <table className="w-full text-xs">
                  <thead className="border-b border-border-muted bg-surface-secondary/50">
                    <tr>
                      <th className="px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-text-muted">Product</th>
                      <th className="px-2 py-1.5 text-left text-xs font-medium uppercase tracking-wide text-text-muted">Producer</th>
                      <th className="px-2 py-1.5 text-center text-xs font-medium uppercase tracking-wide text-text-muted">Yr</th>
                      <th className="px-2 py-1.5 text-center text-xs font-medium uppercase tracking-wide text-text-muted">Pack</th>
                      <th className="px-2 py-1.5 text-center text-xs font-medium uppercase tracking-wide text-text-muted">Qty</th>
                      <th className="px-2 py-1.5 text-right text-xs font-medium uppercase tracking-wide text-text-muted">{currency}/{priceUnitLabel}</th>
                      <th className="px-2 py-1.5 text-right text-xs font-medium uppercase tracking-wide text-text-muted">Total ({currency})</th>
                      {canEditItems && (
                        <th className="px-2 py-1.5 text-center text-xs font-medium uppercase tracking-wide text-text-muted">
                          <span className="sr-only">Actions</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-muted/50">
                    {/* Add new item row */}
                    {isAddingItem && (
                      <tr className="bg-surface-secondary/60">
                        <td className="relative px-2 py-1">
                          <Input
                            placeholder="Search stock, or type a name"
                            aria-label="Product name"
                            value={newItem.productName}
                            onChange={(e) => {
                              setNewItem({ ...newItem, productName: e.target.value, lwin: '' });
                              setStockQuery(e.target.value);
                            }}
                            className="h-8 text-sm"
                          />
                          {newItem.lwin ? (
                            <span className="mt-0.5 block font-mono text-[10px] text-text-muted">
                              {newItem.lwin}
                            </span>
                          ) : null}
                          {showStockMatches ? (
                            <div className="absolute left-2 right-2 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-border-primary bg-fill-primary shadow-lg">
                              {(stockMatches?.data ?? []).map((m) => (
                                <button
                                  key={`${m.lwin18}-${m.caseConfig}`}
                                  type="button"
                                  className="flex w-full flex-col items-start gap-0.5 border-b border-border-muted/50 px-3 py-2 text-left last:border-b-0 hover:bg-fill-secondary"
                                  onClick={() => {
                                    setNewItem({
                                      ...newItem,
                                      productName: m.productName,
                                      producer: m.producer ?? '',
                                      vintage: m.vintage != null ? String(m.vintage) : '',
                                      bottleSize: m.bottleSize ?? '750ml',
                                      caseConfig: m.caseConfig ?? 12,
                                      lwin: m.lwin18,
                                    });
                                    setStockQuery('');
                                  }}
                                >
                                  <span className="text-xs font-medium">{m.productName}</span>
                                  <span className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-text-muted">
                                    {m.lwin18}
                                    <span>
                                      {m.availableCases} {m.caseConfig === 1 ? 'btl' : 'cs'}
                                    </span>
                                    {m.isInTransit ? (
                                      <span className="rounded bg-amber-100 px-1 py-0.5 font-sans font-semibold text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                                        in transit
                                      </span>
                                    ) : null}
                                  </span>
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </td>
                        <td className="px-2 py-1">
                          <Input
                            placeholder="Producer"
                            aria-label="Producer"
                            value={newItem.producer}
                            onChange={(e) => setNewItem({ ...newItem, producer: e.target.value })}
                            className="h-8 text-sm"
                          />
                        </td>
                        <td className="px-2 py-1">
                          <Input
                            placeholder="Year"
                            aria-label="Vintage"
                            value={newItem.vintage}
                            onChange={(e) => setNewItem({ ...newItem, vintage: e.target.value })}
                            className="h-8 w-16 text-center text-sm"
                          />
                        </td>
                        <td className="px-2 py-1 text-center text-xs text-text-muted">
                          <Input
                            placeholder="12"
                            type="number"
                            min={1}
                            aria-label="Bottles per case (1 for a single bottle)"
                            title="Bottles per case (1 for a single bottle)"
                            value={newItem.caseConfig}
                            onChange={(e) => setNewItem({ ...newItem, caseConfig: parseInt(e.target.value) || 12 })}
                            className="h-8 w-14 text-center text-sm"
                          />
                        </td>
                        <td className="px-2 py-1">
                          <Input
                            type="number"
                            min={1}
                            aria-label="Quantity"
                            value={newItem.quantity}
                            onChange={(e) => setNewItem({ ...newItem, quantity: parseInt(e.target.value) || 1 })}
                            className="h-8 w-14 text-center text-sm"
                          />
                        </td>
                        <td className="px-2 py-1">
                          <Input
                            type="number"
                            min={0}
                            step={0.01}
                            placeholder="0.00"
                            aria-label="Price in USD"
                            title="Price in USD"
                            value={newItem.pricePerCaseUsd || ''}
                            onChange={(e) => setNewItem({ ...newItem, pricePerCaseUsd: parseFloat(e.target.value) || 0 })}
                            className="h-8 w-24 text-right text-sm"
                          />
                          <ClientPriceInput
                            rates={order.pricingVariables}
                            onPrice={(price) => setNewItem({ ...newItem, pricePerCaseUsd: price })}
                          />
                        </td>
                        <td className="px-2 py-1 text-right text-xs font-medium tabular-nums">
                          {formatCurrencyValue(getAmount(newItem.quantity * newItem.pricePerCaseUsd), currency)}
                        </td>
                        <td className="px-2 py-1">
                          <div className="flex items-center justify-center gap-0.5">
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={handleAddItem}
                              disabled={isAddingItemPending}
                              className="h-7 w-7 p-0"
                              aria-label="Add this line"
                              title="Add this line"
                            >
                              <Icon icon={isAddingItemPending ? IconLoader2 : IconCheck} size="xs" colorRole="brand" className={isAddingItemPending ? 'animate-spin' : ''} />
                            </Button>
                            <Button
                              variant="ghost"
                              size="xs"
                              onClick={() => setIsAddingItem(false)}
                              className="h-7 w-7 p-0"
                              aria-label="Cancel adding a line"
                              title="Cancel"
                            >
                              <Icon icon={IconX} size="xs" colorRole="muted" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )}
                    {order.items.map((item) => {
                      const isEditing = editingItem?.id === item.id;

                      if (isEditing && editingItem) {
                        return (
                          <tr key={item.id} className="bg-surface-muted/30">
                            <td className="px-2 py-1">
                              <Input
                                aria-label="Product name"
                                value={editingItem.productName}
                                onChange={(e) =>
                                  setEditingItem({ ...editingItem, productName: e.target.value })
                                }
                                className="h-8 text-sm"
                              />
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                aria-label="Producer"
                                value={editingItem.producer}
                                onChange={(e) =>
                                  setEditingItem({ ...editingItem, producer: e.target.value })
                                }
                                className="h-8 text-sm"
                              />
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                aria-label="Vintage"
                                value={editingItem.vintage}
                                onChange={(e) =>
                                  setEditingItem({ ...editingItem, vintage: e.target.value })
                                }
                                className="h-8 w-16 text-center text-sm"
                              />
                            </td>
                            <td className="whitespace-nowrap px-2 py-1 text-center text-xs text-text-muted">
                              {describePcoLine(item).pack}
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                type="number"
                                min={1}
                                aria-label="Quantity"
                                value={editingItem.quantity}
                                onChange={(e) =>
                                  setEditingItem({
                                    ...editingItem,
                                    quantity: parseInt(e.target.value) || 1,
                                  })
                                }
                                className="h-8 w-14 text-center text-sm"
                              />
                            </td>
                            <td className="px-2 py-1">
                              <Input
                                type="number"
                                min={0}
                                step={0.01}
                                aria-label="Price in USD"
                                title="Price in USD"
                                value={editingItem.pricePerCaseUsd}
                                onChange={(e) =>
                                  setEditingItem({
                                    ...editingItem,
                                    pricePerCaseUsd: parseFloat(e.target.value) || 0,
                                  })
                                }
                                className="h-8 w-24 text-right text-sm"
                              />
                              <ClientPriceInput
                                rates={order.pricingVariables}
                                onPrice={(price) => setEditingItem({ ...editingItem, pricePerCaseUsd: price })}
                              />
                            </td>
                            <td className="px-2 py-1 text-right text-xs font-medium tabular-nums">
                              {formatCurrencyValue(getAmount(editingItem.quantity * editingItem.pricePerCaseUsd), currency)}
                            </td>
                            <td className="px-2 py-1">
                              <div className="flex items-center justify-center gap-0.5">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={handleSaveItem}
                                  disabled={isUpdatingItem}
                                  className="h-7 w-7 p-0"
                                  aria-label="Save line"
                                  title="Save"
                                >
                                  <Icon icon={IconCheck} size="xs" colorRole="success" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => setEditingItem(null)}
                                  className="h-7 w-7 p-0"
                                  aria-label="Cancel editing"
                                  title="Cancel"
                                >
                                  <Icon icon={IconX} size="xs" colorRole="muted" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      }

                      const hasLwin = isUsableLwin18(item.lwin);
                      const line = describePcoLine(item);

                      return (
                        <Fragment key={item.id}>
                        <tr className="hover:bg-surface-muted/20">
                          <td className="max-w-[18rem] px-2 py-1.5">
                            <span className="text-xs font-medium">{item.productName}</span>
                            {hasLwin ? (
                              <span className="ml-1 text-xs text-text-muted">
                                ({item.lwin})
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setCodingItemId(codingItemId === item.id ? null : item.id)
                                }
                                disabled={!canEditItems}
                                className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800 hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-900/40 dark:text-amber-300"
                                title={
                                  !canEditItems
                                    ? 'Lines cannot be changed on a delivered or cancelled order'
                                    : item.lwin
                                      ? `Placeholder code: ${item.lwin}`
                                      : 'No LWIN'
                                }
                              >
                                Set LWIN
                              </button>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-xs">{item.producer || '-'}</td>
                          <td className="px-2 py-1.5 text-center text-xs">{item.vintage || '-'}</td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-center text-xs text-text-muted">{line.pack}</td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-center text-xs font-medium tabular-nums" title={line.qty}>
                            {line.count}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs tabular-nums">
                            {formatCurrencyValue(getAmount(item.pricePerCaseUsd), currency)}
                            {isMixedUnits && <span className="text-text-muted">/{line.unit}</span>}
                          </td>
                          <td className="whitespace-nowrap px-2 py-1.5 text-right text-xs font-semibold tabular-nums">
                            {formatCurrencyValue(getAmount(item.totalUsd), currency)}
                          </td>
                          {canEditItems && (
                            <td className="px-2 py-1.5">
                              <div className="flex items-center justify-center gap-0.5">
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => handleEditItem(item)}
                                  className="h-7 w-7 p-0"
                                  aria-label={`Edit ${item.productName}`}
                                  title="Edit line"
                                >
                                  <Icon icon={IconEdit} size="xs" colorRole="muted" />
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  onClick={() => void handleRemoveItem(item.id)}
                                  disabled={isRemovingItem}
                                  className="h-7 w-7 p-0"
                                  aria-label={`Remove ${item.productName}`}
                                  title="Remove line"
                                >
                                  <Icon icon={IconTrash} size="xs" colorRole="danger" />
                                </Button>
                              </div>
                            </td>
                          )}
                        </tr>
                        {codingItemId === item.id && (
                          <tr className="bg-surface-muted/30">
                            <td colSpan={canEditItems ? 8 : 7} className="px-3 py-3">
                              <LwinLookup
                                productName={item.productName}
                                defaultVintage={
                                  item.vintage && /^\d{4}$/.test(item.vintage)
                                    ? Number(item.vintage)
                                    : undefined
                                }
                                defaultCaseSize={item.caseConfig ?? 12}
                                defaultBottleSize={
                                  parseInt(String(item.bottleSize ?? ''), 10) || 750
                                }
                                onSelect={(result) =>
                                  updateItem({
                                    itemId: item.id,
                                    lwin: result.lwin18,
                                    vintage: result.vintage ? String(result.vintage) : undefined,
                                    producer: item.producer ? undefined : (result.producer ?? undefined),
                                  })
                                }
                              />
                              <div className="mt-2 flex justify-end">
                                <Button variant="ghost" size="xs" onClick={() => setCodingItemId(null)}>
                                  Cancel
                                </Button>
                              </div>
                            </td>
                          </tr>
                        )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {!isAddingItem && !editingItem && !codingItemId && (
                <MobileCardList>
                  {order.items.map((item) => (
                    <MobileCard
                      key={item.id}
                      title={item.productName}
                      aside={
                        <span className="text-sm font-semibold tabular-nums">
                          {formatCurrencyValue(getAmount(item.totalUsd), currency)}
                        </span>
                      }
                      meta={[item.producer, item.vintage, describePcoLine(item).pack].filter(Boolean).join(' · ')}
                      fields={[
                        { label: 'Quantity', value: describePcoLine(item).qty },
                        {
                          label: `${currency} per ${describePcoLine(item).isSingle ? 'bottle' : 'case'}`,
                          value: formatCurrencyValue(getAmount(item.pricePerCaseUsd), currency),
                        },
                      ]}
                    >
                      {(canEditItems || !isUsableLwin18(item.lwin)) && (
                        <div className="flex flex-wrap items-center gap-2">
                          {!isUsableLwin18(item.lwin) && (
                            <button
                              type="button"
                              onClick={() => setCodingItemId(item.id)}
                              disabled={!canEditItems}
                              className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-medium text-amber-800 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-amber-900/40 dark:text-amber-300"
                            >
                              Set LWIN
                            </button>
                          )}
                          {canEditItems && (
                            <>
                              <Button variant="outline" size="sm" onClick={() => handleEditItem(item)}>
                                <Icon icon={IconEdit} size="xs" /> Edit
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => void handleRemoveItem(item.id)} disabled={isRemovingItem}>
                                <Icon icon={IconTrash} size="xs" colorRole="danger" /> Remove
                              </Button>
                            </>
                          )}
                        </div>
                      )}
                    </MobileCard>
                  ))}
                </MobileCardList>
              )}
              </>
            ) : (
              <div className="text-center py-4">
                <Typography variant="bodySm" colorRole="muted">
                  No lines on this order yet
                </Typography>
                {canEditItems && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setIsAddingItem(true)}
                    className="mt-2"
                  >
                    <Icon icon={IconPlus} size="xs" />
                    <span className="ml-1">Add first line</span>
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Stock Management - Admin can update statuses except "at_distributor" (distributor action) */}
        {order.items &&
          order.items.length > 0 &&
          !['draft', 'submitted', 'under_cc_review', 'revision_requested', 'cancelled'].includes(
            order.status,
          ) && (
            <StockManagementSection
              orderId={orderId}
              items={order.items.map((item) => ({
                id: item.id,
                productName: item.productName,
                vintage: item.vintage,
                quantity: item.quantity,
                caseConfig: item.caseConfig,
                bottleSize: item.bottleSize,
                source: item.source,
                stockStatus: item.stockStatus,
                stockExpectedAt: item.stockExpectedAt,
                stockConfirmedAt: item.stockConfirmedAt,
                stockNotes: item.stockNotes,
              }))}
              onUpdated={() => void refetch()}
              excludeStatuses={['at_distributor']}
            />
          )}

        {/* Manual invoicing — delivered lines awaiting, or carrying, a manual invoice */}
        {order.items && order.items.length > 0 && order.status !== 'draft' && (
          <ManualInvoicingCard orderId={orderId} />
        )}

        {/*
          Secondary info. Cards keep their own height: stretched to the tall
          pricing card, the distributor and partner cards were mostly empty,
          so those two share one column.
        */}
        <CollapsibleSection
          id="pco-details"
          variant="group"
          title="Pricing & parties"
          icon={IconReceipt2}
          defaultOpen={REVIEW_STATUSES.includes(order.status)}
          summary={
            <span className="text-text-muted">
              <span className="font-medium text-text-primary tabular-nums">
                {formatCurrencyValue(getAmount(order.totalUsd), currency)}
              </span>
              {' · '}
              {order.clientName}
              {' · '}
              {order.distributor?.businessName ?? 'No distributor yet'}
            </span>
          }
        >
        <div className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {/* Order Summary - Full Breakdown for Admin */}
          <Card>
            <CardContent className="p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <Typography variant="labelSm" colorRole="muted">
                  Pricing Breakdown ({currency})
                </Typography>
                {!rateDraft && (
                  <button
                    type="button"
                    onClick={() => {
                      const v = order.pricingVariables;
                      setRateDraft({
                        ccMarginPercent: String(v?.ccMarginPercent ?? ''),
                        importDutyPercent: String(v?.importDutyPercent ?? ''),
                        transferCostPercent: String(v?.transferCostPercent ?? ''),
                        distributorMarginPercent: String(v?.distributorMarginPercent ?? ''),
                        vatPercent: String(v?.vatPercent ?? ''),
                        handlingPerBottleUsd: String(v?.handlingPerBottleUsd ?? 0),
                      });
                    }}
                    className="text-text-muted hover:text-text-primary inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium"
                  >
                    <Icon icon={IconEdit} size="xs" />
                    Override rates
                  </button>
                )}
              </div>
              {/*
                Who owns the wine. When the client does (a Private Cellar
                member's own wine, or wine a client already bought), the lines
                keep the wine's price so the value chain is built off it, and
                the client is charged only what sits on top of it.
              */}
              {(order.orderKind === 'client_sale' || order.orderKind === 'owner_delivery') && (
                <div className="mb-2 flex items-start justify-between gap-3 rounded-lg border border-border-muted p-2">
                  <div className="flex min-w-0 flex-col">
                    <label htmlFor="pco-client-owns-wine" className="text-xs font-medium">
                      Client owns the wine
                    </label>
                    <span className="text-text-muted text-[11px]">
                      {order.cellarRelease
                        ? "A Private Cellar delivery: the member's own wine."
                        : order.orderKind === 'owner_delivery'
                          ? 'The client pays only duty, margins, handling and VAT, not the wine.'
                          : 'Off: the client pays for the wine as well.'}
                    </span>
                  </div>
                  <Switch
                    id="pco-client-owns-wine"
                    checked={order.orderKind === 'owner_delivery'}
                    disabled={isSettingOwnership || !!order.cellarRelease}
                    onCheckedChange={(checked) =>
                      setClientOwnsWine({ orderId, clientOwnsWine: checked })
                    }
                  />
                </div>
              )}
              {order.cellarRateSource && !rateDraft && (
                <p className="text-text-muted mb-2 text-[11px]">
                  Priced at this member&rsquo;s{' '}
                  {order.cellarRateSource === 'bespoke' ? 'own Private Cellar rates' : 'house tariff'}
                  {' '}from the Rates section of their cellar.
                </p>
              )}
              {order.hasPricingOverride && !rateDraft && (
                <p className="mb-2 w-fit rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                  Custom rates for this order
                </p>
              )}
              {/*
                Rates for this order alone. The pricing variables in admin stay
                the default; this is for the order that needs different figures.
              */}
              {rateDraft && (
                <div className="mb-3 flex flex-col gap-1.5 rounded-lg border border-border-muted p-2">
                  {(
                    [
                      ['ccMarginPercent', 'C&C margin'],
                      ['importDutyPercent', 'Import duty'],
                      ['transferCostPercent', 'Transfer'],
                      ['distributorMarginPercent', 'Distributor'],
                      ['vatPercent', 'VAT'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between gap-2 text-xs">
                      <span className="text-text-muted">{label}</span>
                      <span className="flex items-center gap-1">
                        <Input
                          type="number"
                          step="any"
                          min={0}
                          max={100}
                          value={rateDraft[key]}
                          onChange={(event) => setRateDraft({ ...rateDraft, [key]: event.target.value })}
                          className="h-7 w-24 text-right text-xs"
                        />
                        %
                      </span>
                    </label>
                  ))}
                  {/* Handling is dollars per bottle, not a percentage; 0 waives it */}
                  <label className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-text-muted">Handling</span>
                    <span className="flex items-center gap-1">
                      $
                      <Input
                        type="number"
                        step="0.01"
                        min={0}
                        value={rateDraft.handlingPerBottleUsd}
                        onChange={(event) =>
                          setRateDraft({ ...rateDraft, handlingPerBottleUsd: event.target.value })
                        }
                        className="h-7 w-24 text-right text-xs"
                      />
                      /btl
                    </span>
                  </label>
                  {order.zohoSalesOrderId && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300">
                      {order.zohoSalesOrderNumber ?? 'The Zoho order'} is already raised — update its prices in Zoho too.
                    </p>
                  )}
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      isDisabled={
                        isSavingRates ||
                        Object.values(rateDraft).some((value) => value.trim() === '' || Number.isNaN(Number(value)))
                      }
                      onClick={() =>
                        setRates({
                          mode: 'override',
                          orderId,
                          ccMarginPercent: Number(rateDraft.ccMarginPercent),
                          importDutyPercent: Number(rateDraft.importDutyPercent),
                          transferCostPercent: Number(rateDraft.transferCostPercent),
                          distributorMarginPercent: Number(rateDraft.distributorMarginPercent),
                          vatPercent: Number(rateDraft.vatPercent),
                          handlingPerBottleUsd: Number(rateDraft.handlingPerBottleUsd),
                        })
                      }
                    >
                      <Icon icon={IconCheck} size="sm" />
                      Save and recalculate
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setRateDraft(null)}>
                      Cancel
                    </Button>
                    {order.hasPricingOverride && (
                      <button
                        type="button"
                        disabled={isSavingRates}
                        onClick={async () => {
                          if (
                            await confirm({
                              title: `Put ${order.orderNumber} back on the standard pricing variables?`,
                              description: 'The custom rates on this order are replaced and prices recalculated.',
                              confirmLabel: 'Use standard rates',
                            })
                          ) {
                            setRates({ mode: 'standard', orderId });
                          }
                        }}
                        className="text-text-muted ml-auto text-xs font-medium hover:text-text-primary disabled:opacity-40"
                      >
                        Use standard rates
                      </button>
                    )}
                  </div>
                </div>
              )}
              {(() => {
                // Calculate derived values for full breakdown
                const lineItemsTotal = order.items?.reduce(
                  (sum, item) => sum + Number(item.pricePerCaseUsd) * item.quantity,
                  0
                ) ?? 0;
                /*
                  When the client owns the wine the order stores only what is
                  charged over it, so the wine's value is added back here to
                  show the whole chain, then taken off again at the foot.
                */
                const ownedGoods =
                  order.orderKind === 'owner_delivery' && lineItemsTotal > 0 ? lineItemsTotal : 0;
                const landedDutyFree = (Number(order.subtotalUsd) || 0) + ownedGoods;
                const handlingPerBottle = order.pricingVariables?.handlingPerBottleUsd ?? 0;
                const bottlesPriced =
                  order.items?.reduce((sum, item) => sum + pcoLineBottles(item), 0) ?? 0;
                const handlingUsd = lineItemsTotal > 0 ? handlingPerBottle * bottlesPriced : 0;
                const ccMargin = landedDutyFree - lineItemsTotal - handlingUsd;
                const dutyUsd = Number(order.dutyUsd) || 0;
                /*
                  The order's logistics figure holds the percentage transfer
                  and the distributor's own logistics per bottle together; the
                  per-bottle part is split back out so each shows as itself.
                */
                const logisticsTotalUsd = Number(order.logisticsUsd) || 0;
                const distLogisticsPerBottle =
                  order.pricingVariables?.distributorLogisticsPerBottleUsd ?? 0;
                const distLogisticsUsd =
                  lineItemsTotal > 0
                    ? Math.min(logisticsTotalUsd, distLogisticsPerBottle * bottlesPriced)
                    : 0;
                const transferUsd = logisticsTotalUsd - distLogisticsUsd;
                const dutyPaidLanded = landedDutyFree + dutyUsd + logisticsTotalUsd;
                const vatUsd = Number(order.vatUsd) || 0;
                const totalUsd = (Number(order.totalUsd) || 0) + ownedGoods;
                const afterDistributor = totalUsd - vatUsd;
                const distributorMargin = afterDistributor - dutyPaidLanded;

                // Derive actual percentages from values
                const ccMarginPct = lineItemsTotal > 0 ? ((1 - lineItemsTotal / (landedDutyFree - handlingUsd)) * 100) : 2.5;
                const dutyPct = landedDutyFree > 0 ? ((dutyUsd / landedDutyFree) * 100) : 20;
                const transferPct = landedDutyFree > 0 ? ((transferUsd / landedDutyFree) * 100) : 0.75;
                const distPct = afterDistributor > 0 ? ((1 - dutyPaidLanded / afterDistributor) * 100) : 7.5;
                const distLogisticsAed =
                  Math.round(distLogisticsPerBottle * USD_TO_AED * 100) / 100;
                const vatPct = afterDistributor > 0 ? ((vatUsd / afterDistributor) * 100) : 5;
                /*
                  Each rate as the order is priced at it. Worked back out of the
                  rounded totals they read 4.8978, 7.5006, 4.9994; the rate is
                  only shown that way when the order was priced at a different
                  one, and then to two places.
                */
                const rates = order.pricingVariables;
                const shown = (configured: number | null | undefined, derived: number) =>
                  configured != null && Math.abs(configured - derived) < 0.01
                    ? configured
                    : Math.round(derived * 100) / 100;
                const shownMarginPct = shown(rates?.ccMarginPercent, ccMarginPct);
                const shownDutyPct = shown(rates?.importDutyPercent, dutyPct);
                const shownTransferPct = shown(rates?.transferCostPercent, transferPct);
                const shownDistPct = shown(rates?.distributorMarginPercent, distPct);
                const shownVatPct = shown(rates?.vatPercent, vatPct);
                // Up to four places: a margin keyed as 4.8976 must not read as 4.9
                const fmtPct = (v: number) => Number.isInteger(v) ? v.toString() : v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');

                return (
                  <div className="space-y-1 text-xs tabular-nums">
                    {/* Line Items */}
                    <div className="flex justify-between">
                      <span className="text-text-muted">Line Items Total</span>
                      <span>{formatCurrencyValue(getAmount(lineItemsTotal), currency)}</span>
                    </div>
                    <div className="flex justify-between text-text-muted">
                      <span className="pl-2">+ C&C Margin ({fmtPct(shownMarginPct)}%)</span>
                      <span>{formatCurrencyValue(getAmount(ccMargin), currency)}</span>
                    </div>
                    {handlingUsd > 0 && (
                      <div className="flex justify-between text-text-muted">
                        <span className="pl-2">
                          + Handling ({formatCurrencyValue(getAmount(handlingPerBottle), currency)} × {bottlesPriced} btl)
                        </span>
                        <span>{formatCurrencyValue(getAmount(handlingUsd), currency)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-medium">
                      <span>= Landed Duty Free</span>
                      <span>{formatCurrencyValue(getAmount(landedDutyFree), currency)}</span>
                    </div>

                    <Divider className="my-1" />

                    {/* Duties & Transfer */}
                    <div className="flex justify-between text-text-muted">
                      <span className="pl-2">+ Import Duty ({fmtPct(shownDutyPct)}%)</span>
                      <span>{formatCurrencyValue(getAmount(dutyUsd), currency)}</span>
                    </div>
                    {(transferUsd > 0.004 || distLogisticsUsd === 0) && (
                      <div className="flex justify-between text-text-muted">
                        <span className="pl-2">+ Transfer ({fmtPct(shownTransferPct)}%)</span>
                        <span>{formatCurrencyValue(getAmount(transferUsd), currency)}</span>
                      </div>
                    )}
                    {distLogisticsUsd > 0 && (
                      <div className="flex justify-between text-text-muted">
                        <span className="pl-2">
                          + Distributor logistics (AED {distLogisticsAed} × {bottlesPriced} btl)
                        </span>
                        <span>{formatCurrencyValue(getAmount(distLogisticsUsd), currency)}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-medium">
                      <span>= Duty Paid Landed</span>
                      <span>{formatCurrencyValue(getAmount(dutyPaidLanded), currency)}</span>
                    </div>

                    <Divider className="my-1" />

                    {/* Distributor Margin */}
                    <div className="flex justify-between text-text-muted">
                      <span className="pl-2">+ Distributor ({fmtPct(shownDistPct)}%)</span>
                      <span>{formatCurrencyValue(getAmount(distributorMargin), currency)}</span>
                    </div>
                    <div className="flex justify-between font-medium">
                      <span>= Before VAT</span>
                      <span>{formatCurrencyValue(getAmount(afterDistributor), currency)}</span>
                    </div>

                    <Divider className="my-1" />

                    {/* VAT & Total */}
                    <div className="flex justify-between text-text-muted">
                      <span className="pl-2">+ VAT ({fmtPct(shownVatPct)}%)</span>
                      <span>{formatCurrencyValue(getAmount(vatUsd), currency)}</span>
                    </div>
                    <div className="flex justify-between font-semibold text-sm pt-1">
                      <span>{ownedGoods > 0 ? 'Value chain total' : 'Total'}</span>
                      <span>{formatCurrencyValue(getAmount(totalUsd), currency)}</span>
                    </div>
                    {ownedGoods > 0 && (
                      <>
                        <div className="flex justify-between text-text-muted">
                          <span className="pl-2">− Wine the client owns</span>
                          <span>{formatCurrencyValue(getAmount(ownedGoods), currency)}</span>
                        </div>
                        <div className="flex justify-between font-semibold text-sm pt-1">
                          <span>Client pays</span>
                          <span>{formatCurrencyValue(getAmount(totalUsd - ownedGoods), currency)}</span>
                        </div>
                        <div className="flex justify-between text-text-muted">
                          <span>Distributor pays C&C</span>
                          <span>
                            {formatCurrencyValue(
                              getAmount((Number(order.subtotalUsd) || 0) + transferUsd),
                              currency,
                            )}
                          </span>
                        </div>
                      </>
                    )}
                  </div>
                );
              })()}
            </CardContent>
          </Card>

          {/* Client — editable, and the verification gate */}
          <OrderClientCard
            client={order.client ?? null}
            orderId={orderId}
            fallback={{
              name: order.clientName,
              email: order.clientEmail,
              phone: order.clientPhone,
            }}
          />

          <div className="flex min-w-0 flex-col gap-4">
          {/* Distributor - With logo */}
          <Card id="pco-distributor" className="scroll-mt-20">
            <CardContent className="p-4">
              <div className="mb-3 flex items-center gap-1.5">
                <Icon icon={IconTruck} size="xs" colorRole="muted" />
                <Typography variant="labelSm" colorRole="muted">
                  Distributor
                </Typography>
              </div>
              {canAssignDistributor ? (
                <Select
                  value={order.distributor?.id}
                  onValueChange={handleDistributorAssign}
                  disabled={isAssigningDistributor}
                >
                  <SelectTrigger className="h-8 text-xs" aria-label="Distributor">
                    <SelectValue placeholder="Select distributor..." />
                  </SelectTrigger>
                  <SelectContent>
                    {distributors.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        <div className="flex items-center gap-2">
                          {d.logoUrl ? (
                            <Image
                              src={d.logoUrl}
                              alt={d.businessName}
                              width={20}
                              height={20}
                              className="rounded object-contain"
                              // Logos are pasted from anywhere; the optimiser only serves allow-listed hosts
                              unoptimized
                            />
                          ) : (
                            <div className="flex h-5 w-5 items-center justify-center rounded bg-fill-muted">
                              <Icon icon={IconBuilding} size="xs" colorRole="muted" />
                            </div>
                          )}
                          <span>{d.businessName}</span>
                        </div>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : order.distributor ? (
                <div className="flex items-center gap-3">
                  {order.distributor.logoUrl ? (
                    <Image
                      src={order.distributor.logoUrl}
                      alt={order.distributor.businessName}
                      width={48}
                      height={48}
                      className="rounded-lg border border-border-muted object-contain p-1"
                      unoptimized
                    />
                  ) : (
                    <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-border-muted bg-fill-muted">
                      <Icon icon={IconTruck} size="md" colorRole="muted" />
                    </div>
                  )}
                  <Typography variant="bodySm" className="min-w-0 truncate font-medium" title={order.distributor.businessName}>
                    {order.distributor.businessName}
                  </Typography>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-lg border border-dashed border-border-muted bg-surface-muted">
                    <Icon icon={IconTruck} size="md" colorRole="muted" />
                  </div>
                  <Typography variant="bodyXs" colorRole="muted">
                    {['draft', 'submitted', 'under_cc_review', 'revision_requested'].includes(order.status)
                      ? 'Assign after approval'
                      : 'No distributor assigned'}
                  </Typography>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Partner Info - With logo */}
          <Card>
            <CardContent className="p-4">
              <div className="mb-3 flex items-center gap-1.5">
                <Icon icon={IconBuilding} size="xs" colorRole="muted" />
                <Typography variant="labelSm" colorRole="muted">
                  Partner
                </Typography>
              </div>
              <div className="flex items-center gap-3">
                {order.partner?.logoUrl ? (
                  <Image
                    src={order.partner.logoUrl}
                    alt={order.partner.businessName}
                    width={48}
                    height={48}
                    className="rounded-lg border border-border-muted object-contain p-1"
                    unoptimized
                  />
                ) : (
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-lg border border-border-muted"
                    style={{
                      backgroundColor: order.partner?.brandColor
                        ? `${order.partner.brandColor}20`
                        : undefined,
                    }}
                  >
                    <Icon icon={IconBuilding} size="md" colorRole="muted" />
                  </div>
                )}
                <div className="min-w-0">
                  <Typography variant="bodySm" className="truncate font-medium" title={order.partner?.businessName}>
                    {order.partner?.businessName ?? 'Unknown'}
                  </Typography>
                  <Typography variant="bodyXs" colorRole="muted">
                    Created {formatDate(order.createdAt)}
                  </Typography>
                </div>
              </div>
            </CardContent>
          </Card>
          </div>
        </div>
        </CollapsibleSection>

        {/* Payment & Documents - Full Width */}
        <CollapsibleSection
          id="pco-payment"
          variant="group"
          title="Payment & documents"
          icon={IconCreditCard}
          defaultOpen={PAYMENT_STATUSES.includes(order.status)}
        >
        <div className="grid gap-4 lg:grid-cols-2">
          <Card>
            <CardContent className="p-4">
              <PaymentTracker order={order} isAdmin onPaymentConfirmed={() => void refetch()} />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-4">
              <Typography variant="headingSm" className="mb-3">
                Documents
              </Typography>
              <DocumentUpload orderId={orderId} />
            </CardContent>
          </Card>
        </div>
        </CollapsibleSection>

        {/* Full Image Modal for Proof of Delivery */}
        {showDeliveryPhoto && order.deliveryPhoto && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Proof of delivery"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
            onClick={() => setShowDeliveryPhoto(false)}
          >
            <button
              type="button"
              aria-label="Close photo"
              className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white hover:bg-white/20"
              onClick={() => setShowDeliveryPhoto(false)}
            >
              <IconX size={24} />
            </button>
            <Image
              src={fileHref(order.deliveryPhoto)}
              alt="Proof of delivery"
              width={1200}
              height={800}
              className="max-h-[90vh] max-w-[90vw] rounded-lg object-contain"
              unoptimized
            />
          </div>
        )}

        {/* Order completion, not yet due: collapsed until delivery */}
        {!['delivered', 'distributor_paid'].includes(order.status) && (
          <OrderCompletionCard
            prominent={false}
            order={order}
            distributorPaymentRef={distributorPaymentRef}
            onDistributorPaymentRefChange={setDistributorPaymentRef}
            onConfirmDistributorPayment={(paidOn) =>
              confirmDistributorPayment({ reference: distributorPaymentRef || undefined, paidOn })
            }
            isConfirmingDistributorPayment={isConfirmingDistributorPayment}
            partnerPaymentRef={partnerPaymentRef}
            onPartnerPaymentRefChange={setPartnerPaymentRef}
            onMarkPartnerPaid={(paidOn) => markPartnerPaid({ reference: partnerPaymentRef || undefined, paidOn })}
            isMarkingPartnerPaid={isMarkingPartnerPaid}
            onEditPayment={(stage, paidOn, reference) => editPaymentRecord({ stage, paidOn, reference })}
            isEditingPayment={isEditingPayment}
            onViewDeliveryPhoto={() => setShowDeliveryPhoto(true)}
            formatDate={formatDate}
          />
        )}

        {/*
          Notes, editable. They were fixed once the order was raised, so a
          note that had gone out of date stayed on the order for good. The old
          text is kept in the activity log.
        */}
        <CollapsibleSection
          id="pco-notes"
          title="Notes"
          icon={IconNotes}
          summary={(() => {
            const filled = [order.partnerNotes, order.deliveryNotes, order.partnerReference].filter(
              (v) => v && v.trim(),
            ).length;
            return (
              <span className="text-text-muted">
                {filled === 0 ? 'None yet' : `${filled} of 3 filled in`}
              </span>
            );
          })()}
        >
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  { key: 'partnerNotes', label: 'Partner Notes', value: order.partnerNotes },
                  { key: 'deliveryNotes', label: 'Delivery Notes', value: order.deliveryNotes },
                  { key: 'partnerReference', label: "Partner's Reference", value: order.partnerReference },
                ] as const
              ).map(({ key, label, value }) => (
                <div key={key}>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <Typography variant="labelSm" colorRole="muted">
                      {label}
                    </Typography>
                    {editingNote?.key !== key && (
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingNote({ key, text: value ?? '' })}
                          className="text-text-muted hover:text-text-primary inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium"
                        >
                          <Icon icon={value ? IconEdit : IconPlus} size="xs" />
                          {value ? 'Edit' : 'Add'}
                        </button>
                        {value && (
                          <button
                            type="button"
                            disabled={isSavingNotes}
                            onClick={async () => {
                              if (
                                await confirm({
                                  title: `Delete the ${label.toLowerCase()} on ${order.orderNumber}?`,
                                  confirmLabel: 'Delete',
                                  tone: 'danger',
                                })
                              ) {
                                saveNotes({ orderId: order.id, [key]: '' });
                              }
                            }}
                            className="text-text-muted inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-medium hover:text-red-700 disabled:opacity-40"
                          >
                            <Icon icon={IconTrash} size="xs" />
                            Delete
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  {editingNote?.key === key ? (
                    <div className="flex flex-col gap-2">
                      <textarea
                        aria-label={label}
                        value={editingNote.text}
                        onChange={(event) => setEditingNote({ key, text: event.target.value })}
                        rows={5}
                        autoFocus
                        className="border-border-muted bg-surface-primary text-text-primary focus:border-text-primary w-full rounded-lg border px-3 py-2 text-sm outline-none"
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          isDisabled={isSavingNotes}
                          onClick={() => saveNotes({ orderId: order.id, [key]: editingNote.text })}
                        >
                          <Icon icon={IconCheck} size="sm" />
                          Save
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setEditingNote(null)}>
                          Cancel
                        </Button>
                      </div>
                    </div>
                  ) : value ? (
                    <Typography variant="bodySm" className="whitespace-pre-line">
                      {value}
                    </Typography>
                  ) : (
                    <Typography variant="bodySm" colorRole="muted">
                      None
                    </Typography>
                  )}
                </div>
              ))}
            </div>
        </CollapsibleSection>

        {/* Activity Log - Full timeline with filters */}
        <CollapsibleSection
          id="pco-activity"
          title="Activity log"
          icon={IconHistory}
          summary={
            <span className="text-text-muted">
              {order.activityLogs?.length || 0} entries
              {order.activityLogs?.at(-1)?.createdAt
                ? ` · latest ${formatDate(order.activityLogs.at(-1)?.createdAt)}`
                : ''}
            </span>
          }
          actions={
              <div className="flex flex-wrap gap-1" role="group" aria-label="Filter activity">
                {(['all', 'partner', 'distributor', 'admin'] as const).map((filter) => (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={activityFilter === filter}
                    onClick={() => setActivityFilter(filter)}
                    className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                      activityFilter === filter
                        ? 'bg-text-primary text-surface-primary'
                        : 'bg-surface-secondary text-text-muted hover:bg-surface-muted'
                    }`}
                  >
                    {filter === 'all' ? 'All' : filter === 'admin' ? 'C&C' : filter.charAt(0).toUpperCase() + filter.slice(1)}
                  </button>
                ))}
              </div>
          }
        >
            <Typography variant="bodyXs" colorRole="muted" className="mb-4">
              Every action on this order by the partner, the distributor and C&C
            </Typography>
            <OrderNoteComposer
              audience="admin"
              orderId={order.id}
              partnerName={order.partner?.businessName}
              distributorName={order.distributor?.businessName}
            />
            <ActivityTimeline
              activities={
                order.activityLogs?.filter((activity) => {
                  if (activityFilter === 'all') return true;
                  if (activityFilter === 'partner') {
                    return activity.partnerId && !activity.user?.email?.includes('@craftculture');
                  }
                  if (activityFilter === 'distributor') {
                    // Distributor actions typically have distributor-related actions
                    const distributorActions = [
                      'distributor_verified',
                      'distributor_assigned',
                      'stock_received_at_distributor',
                      'delivery_scheduled',
                      'delivery_photo_uploaded',
                      'marked_in_transit',
                      'marked_delivered',
                      'contact_attempted',
                    ];
                    return distributorActions.some((a) => activity.action.includes(a));
                  }
                  if (activityFilter === 'admin') {
                    // Admin actions or system actions
                    return activity.user?.email?.includes('@craftculture') || !activity.partnerId;
                  }
                  return true;
                }) || []
              }
            />
        </CollapsibleSection>
      </div>
      {confirmDialog}
    </div>
  );
};

/** Wrap in PrinterProvider since PCO page is outside the WMS layout */
const AdminPrivateOrderDetailWithPrinter = () => (
  <PrinterProvider>
    <AdminPrivateOrderDetailPage />
  </PrinterProvider>
);

export default AdminPrivateOrderDetailWithPrinter;
