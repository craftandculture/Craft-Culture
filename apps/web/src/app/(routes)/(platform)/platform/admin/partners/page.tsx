'use client';

import {
  IconBuilding,
  IconCopy,
  IconCreditCard,
  IconExternalLink,
  IconKey,
  IconLock,
  IconMail,
  IconMapPin,
  IconPhone,
  IconPhoto,
  IconPlus,
  IconReceipt,
  IconSearch,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import { toast } from 'sonner';

import AdminPageHeader from '@/app/_admin/components/AdminPageHeader';
import DuplicatePartners from '@/app/_partners/components/DuplicatePartners';
import buildApiKeyEmail from '@/app/_partners/utils/buildApiKeyEmail';
import AlertDialog from '@/app/_ui/components/AlertDialog/AlertDialog';
import AlertDialogAction from '@/app/_ui/components/AlertDialog/AlertDialogAction';
import AlertDialogCancel from '@/app/_ui/components/AlertDialog/AlertDialogCancel';
import AlertDialogContent from '@/app/_ui/components/AlertDialog/AlertDialogContent';
import AlertDialogDescription from '@/app/_ui/components/AlertDialog/AlertDialogDescription';
import AlertDialogFooter from '@/app/_ui/components/AlertDialog/AlertDialogFooter';
import AlertDialogHeader from '@/app/_ui/components/AlertDialog/AlertDialogHeader';
import AlertDialogTitle from '@/app/_ui/components/AlertDialog/AlertDialogTitle';
import AlertDialogTrigger from '@/app/_ui/components/AlertDialog/AlertDialogTrigger';
import Button from '@/app/_ui/components/Button/Button';
import ButtonContent from '@/app/_ui/components/Button/ButtonContent';
import Card from '@/app/_ui/components/Card/Card';
import CardContent from '@/app/_ui/components/Card/CardContent';
import Dialog from '@/app/_ui/components/Dialog/Dialog';
import DialogContent from '@/app/_ui/components/Dialog/DialogContent';
import DialogDescription from '@/app/_ui/components/Dialog/DialogDescription';
import DialogHeader from '@/app/_ui/components/Dialog/DialogHeader';
import DialogTitle from '@/app/_ui/components/Dialog/DialogTitle';
import DialogTrigger from '@/app/_ui/components/Dialog/DialogTrigger';
import Typography from '@/app/_ui/components/Typography/Typography';
import WarehouseUpdatesSection from '@/app/_warehouseUpdates/components/WarehouseUpdatesSection';
import useTRPC from '@/lib/trpc/browser';


import PartnerContactsSection from '../wine-partners/PartnerContactsSection';

type PartnerType = 'distributor';
type PartnerStatus = 'active' | 'inactive' | 'suspended';

interface PaymentDetails {
  bankName?: string;
  accountName?: string;
  accountNumber?: string;
  sortCode?: string;
  iban?: string;
  swiftBic?: string;
  reference?: string;
  paymentUrl?: string;
}

/**
 * Admin page for managing distributors
 *
 * Distributors are licensed mainland entities that fulfill private client orders.
 * They receive payment from customers and purchase inventory from C&C.
 * Note: "Partners" in the codebase refers to wine companies who source stock and bring clients.
 */
/** A stored rate (0.05) as the percentage typed in the form ('5'), or blank */
const percentText = (rate: number | null | undefined) =>
  rate === null || rate === undefined
    ? ''
    : String(Math.round(rate * 100 * 10000) / 10000);

/**
 * A typed figure: null when blank, undefined when it is not a number
 *
 * Distinguishing the two is the point. `parseFloat(x) || 0` turned both a
 * blank and a typo into zero and saved it.
 */
const parseOptionalNumber = (text: string): number | null | undefined => {
  const trimmed = text.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
};

const DistributorsPage = () => {
  const api = useTRPC();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<PartnerStatus | 'all'>('all');
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [isApiKeyDialogOpen, setIsApiKeyDialogOpen] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState<string | null>(null);
  const [generatedApiKey, setGeneratedApiKey] = useState<string | null>(null);
  /* What the new key was granted, for the email that hands it over */
  const [generatedKeyInfo, setGeneratedKeyInfo] = useState<{
    name: string;
    permissions: string[];
  } | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [copied, setCopied] = useState(false);
  const [emailCopied, setEmailCopied] = useState(false);

  // Form state for creating partner
  const [newPartner, setNewPartner] = useState({
    type: 'distributor' as PartnerType,
    businessName: '',
    businessAddress: '',
    businessPhone: '',
    businessEmail: '',
    taxId: '',
    logoUrl: '',
    enableBankTransfer: false,
    enablePaymentLink: false,
    paymentDetails: {} as PaymentDetails,
    commissionRate: 0,
  });

  // Form state for creating API key
  const [newApiKey, setNewApiKey] = useState({
    name: '',
    permissions: ['read:inventory'] as ('read:inventory' | 'read:own_stock' | 'feed:partner')[],
  });

  // Edit partner dialog state
  const [isEditDialogOpen, setIsEditDialogOpen] = useState(false);
  const [editingPartner, setEditingPartner] = useState<{
    id: string;
    businessName: string;
    businessAddress: string;
    businessPhone: string;
    businessEmail: string;
    taxId: string;
    logoUrl: string;
    enableBankTransfer: boolean;
    enablePaymentLink: boolean;
    paymentDetails: PaymentDetails | null;
    commissionRate: number;
    /*
      PCO pricing fields, held as typed. Blank means "no figure of their own,
      use the global default"; numbers are parsed only on save, so a blank is
      never written back as 0 or the default, and the duty field no longer
      rounds what is being typed.
    */
    pcoDutyRatePct: string;
    pcoVatRatePct: string;
    logisticsCostPerCase: string;
    // Finance email for proforma invoices
    financeEmail: string;
  } | null>(null);

  // Fetch distributors only (not wine partners)
  const { data, isLoading, refetch } = useQuery({
    ...api.partners.getMany.queryOptions({
      type: 'distributor',
      status: statusFilter === 'all' ? undefined : statusFilter,
      search: searchQuery || undefined,
    }),
  });

  // Create partner mutation
  const { mutate: createPartner, isPending: isCreating } = useMutation(
    api.partners.create.mutationOptions({
      onSuccess: () => {
        void refetch();
        setIsCreateDialogOpen(false);
        setNewPartner({
          type: 'distributor',
          businessName: '',
          businessAddress: '',
          businessPhone: '',
          businessEmail: '',
          taxId: '',
          logoUrl: '',
          enableBankTransfer: false,
          enablePaymentLink: false,
          paymentDetails: {},
          commissionRate: 0,
        });
      },
    }),
  );

  // Update partner mutation
  const { mutate: updatePartner, isPending: isUpdating } = useMutation(
    api.partners.update.mutationOptions({
      onSuccess: () => {
        void refetch();
        setIsEditDialogOpen(false);
        setEditingPartner(null);
      },
      onError: (error) => toast.error(error.message),
    }),
  );

  // Create API key mutation
  const { mutate: createApiKey, isPending: isCreatingKey } = useMutation(
    api.partners.apiKeys.create.mutationOptions({
      onSuccess: (data) => {
        setGeneratedApiKey(data.key);
        setGeneratedKeyInfo({ name: data.name ?? newApiKey.name, permissions: data.permissions ?? [] });
        void refetch();
      },
    }),
  );

  // Revoke API key mutation
  const { mutate: revokeApiKey, isPending: isRevoking } = useMutation(
    api.partners.apiKeys.revoke.mutationOptions({
      onSuccess: () => {
        void refetch();
      },
    }),
  );

  // Delete API key mutation
  const { mutate: deleteApiKey, isPending: isDeletingKey } = useMutation(
    api.partners.apiKeys.delete.mutationOptions({
      onSuccess: () => {
        void refetch();
      },
    }),
  );

  // Delete partner mutation
  const { mutate: deletePartner, isPending: isDeletingPartner } = useMutation(
    api.partners.delete.mutationOptions({
      onSuccess: () => {
        void refetch();
      },
    }),
  );

  const partners = data ?? [];

  const getStatusBadge = (status: PartnerStatus) => {
    switch (status) {
      case 'active':
        return (
          <span className="bg-text-primary/10 text-text-primary border border-text-primary inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium">
            Active
          </span>
        );
      case 'inactive':
        return (
          <span className="bg-fill-muted text-text-muted border border-border-muted inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium">
            Inactive
          </span>
        );
      case 'suspended':
        return (
          <span className="bg-fill-warning/10 text-text-warning border border-border-warning inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium">
            Suspended
          </span>
        );
    }
  };

  const handleCopyApiKey = () => {
    if (generatedApiKey) {
      void navigator.clipboard.writeText(generatedApiKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  /*
    The handover email for the key just generated: built from the key, what
    it may read and where the docs are, so nobody types it out by hand.
  */
  const selectedPartner = partners.find((partner) => partner.id === selectedPartnerId);
  const keyEmail =
    generatedApiKey && generatedKeyInfo
      ? buildApiKeyEmail({
          partnerName: selectedPartner?.businessName ?? 'Partner',
          keyName: generatedKeyInfo.name,
          key: generatedApiKey,
          permissions: generatedKeyInfo.permissions,
          origin: typeof window === 'undefined' ? 'https://wine.craftculture.xyz' : window.location.origin,
        })
      : null;

  const handleCopyEmail = () => {
    if (!keyEmail) return;
    void navigator.clipboard.writeText(`Subject: ${keyEmail.subject}\n\n${keyEmail.body}`);
    setEmailCopied(true);
    setTimeout(() => setEmailCopied(false), 2000);
  };

  const handleOpenEmail = () => {
    if (!keyEmail) return;
    const query = `subject=${encodeURIComponent(keyEmail.subject)}&body=${encodeURIComponent(keyEmail.body)}`;
    window.location.href = `mailto:${encodeURIComponent(emailTo.trim())}?${query}`;
  };

  const handleCreateApiKey = (partnerId: string) => {
    setSelectedPartnerId(partnerId);
    setGeneratedApiKey(null);
    setGeneratedKeyInfo(null);
    setEmailTo(partners.find((partner) => partner.id === partnerId)?.businessEmail ?? '');
    setNewApiKey({ name: '', permissions: ['read:inventory'] });
    setIsApiKeyDialogOpen(true);
  };

  const handleEditPartner = (partner: (typeof partners)[0]) => {
    // Infer enabled payment methods from paymentDetails
    const hasBankDetails = !!(
      partner.paymentDetails?.bankName ||
      partner.paymentDetails?.iban ||
      partner.paymentDetails?.accountNumber
    );
    const hasPaymentLink = !!partner.paymentDetails?.paymentUrl;

    setEditingPartner({
      id: partner.id,
      businessName: partner.businessName,
      businessAddress: partner.businessAddress || '',
      businessPhone: partner.businessPhone || '',
      businessEmail: partner.businessEmail || '',
      taxId: partner.taxId || '',
      logoUrl: partner.logoUrl || '',
      enableBankTransfer: hasBankDetails,
      enablePaymentLink: hasPaymentLink,
      paymentDetails: partner.paymentDetails,
      commissionRate: partner.commissionRate,
      // PCO pricing fields: blank when the partner has none of its own
      pcoDutyRatePct: percentText(partner.pcoDutyRate),
      pcoVatRatePct: percentText(partner.pcoVatRate),
      logisticsCostPerCase:
        partner.logisticsCostPerCase === null || partner.logisticsCostPerCase === undefined
          ? ''
          : String(partner.logisticsCostPerCase),
      // Finance email
      financeEmail: partner.financeEmail || '',
    });
    setIsEditDialogOpen(true);
  };

  const handleSavePartner = () => {
    if (!editingPartner) return;

    /*
      Bank details are copied whole — sort code and reference included, which
      this form does not show and used to drop on every save — and an empty
      set is sent as null so turning a method off actually clears it.
    */
    const paymentDetails: PaymentDetails = {};
    if (editingPartner.enableBankTransfer && editingPartner.paymentDetails) {
      const { paymentUrl: _link, ...bank } = editingPartner.paymentDetails;
      Object.assign(paymentDetails, bank);
    }
    if (editingPartner.enablePaymentLink && editingPartner.paymentDetails) {
      paymentDetails.paymentUrl = editingPartner.paymentDetails.paymentUrl;
    }
    const hasPayment = Object.values(paymentDetails).some(Boolean);

    const duty = parseOptionalNumber(editingPartner.pcoDutyRatePct);
    const vat = parseOptionalNumber(editingPartner.pcoVatRatePct);
    const logistics = parseOptionalNumber(editingPartner.logisticsCostPerCase);

    if (duty === undefined || vat === undefined || logistics === undefined) {
      toast.error('Duty, VAT and logistics must be numbers, or left blank to use the default.');
      return;
    }

    updatePartner({
      partnerId: editingPartner.id,
      businessName: editingPartner.businessName,
      // Sent as typed, blanks included: the server clears a blank field
      businessAddress: editingPartner.businessAddress,
      businessPhone: editingPartner.businessPhone,
      businessEmail: editingPartner.businessEmail,
      taxId: editingPartner.taxId,
      logoUrl: editingPartner.logoUrl,
      paymentDetails: hasPayment ? paymentDetails : null,
      commissionRate: editingPartner.commissionRate,
      // PCO pricing fields; null falls back to the global default
      pcoDutyRate: duty === null ? null : duty / 100,
      pcoVatRate: vat === null ? null : vat / 100,
      logisticsCostPerCase: logistics,
      // Finance email
      financeEmail: editingPartner.financeEmail,
    });
  };

  const handleCreatePartner = () => {
    // Build payment details based on enabled methods
    const paymentDetails: PaymentDetails = {};
    if (newPartner.enableBankTransfer) {
      paymentDetails.bankName = newPartner.paymentDetails.bankName;
      paymentDetails.accountName = newPartner.paymentDetails.accountName;
      paymentDetails.accountNumber = newPartner.paymentDetails.accountNumber;
      paymentDetails.iban = newPartner.paymentDetails.iban;
      paymentDetails.swiftBic = newPartner.paymentDetails.swiftBic;
    }
    if (newPartner.enablePaymentLink) {
      paymentDetails.paymentUrl = newPartner.paymentDetails.paymentUrl;
    }

    createPartner({
      type: newPartner.type,
      businessName: newPartner.businessName,
      businessAddress: newPartner.businessAddress,
      businessPhone: newPartner.businessPhone || undefined,
      businessEmail: newPartner.businessEmail || undefined,
      taxId: newPartner.taxId,
      logoUrl: newPartner.logoUrl || undefined,
      paymentDetails: Object.keys(paymentDetails).length > 0 ? paymentDetails : undefined,
      commissionRate: newPartner.commissionRate,
    });
  };

  return (
    <div className="container mx-auto max-w-7xl px-4 sm:px-6 py-6 sm:py-8">
      <div className="space-y-6">
        {/*
          Shown only when there is something to fix. A business recorded twice
          splits its stock across two owner filters and, less visibly, its
          pricing — margins are held against the partner id, so a rate set on
          one record does not reach wine owned by the other.
        */}
        <DuplicatePartners />

        {/* Header */}
        <AdminPageHeader
          title="Licensed Distributors"
          description="Manage licensed distributors that fulfill B2C orders"
          actions={
            <>
              <Link href="/docs/api" target="_blank">
                <Button variant="outline">
                  <ButtonContent iconRight={IconExternalLink}>Catalogue API Docs</ButtonContent>
                </Button>
              </Link>
              <Link href="/docs/stock-api" target="_blank">
                <Button variant="outline">
                  <ButtonContent iconRight={IconExternalLink}>Stock API Docs</ButtonContent>
                </Button>
              </Link>
              <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
                <DialogTrigger asChild>
                  <Button variant="default" colorRole="brand">
                    <ButtonContent iconLeft={IconPlus}>Add Distributor</ButtonContent>
                  </Button>
                </DialogTrigger>
                <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
                  <DialogHeader>
                    <DialogTitle>Add Distributor</DialogTitle>
                    <DialogDescription>
                      Add a licensed distributor that will fulfill B2C orders
                    </DialogDescription>
                  </DialogHeader>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleCreatePartner();
                    }}
                    className="space-y-6 mt-4"
                  >
                    {/* Business Details Section */}
                    <div className="space-y-4">
                      <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                        <IconBuilding className="h-4 w-4" />
                        Business Details
                      </Typography>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="col-span-2">
                          <label className="block text-sm font-medium text-text-primary mb-1">
                            Business Name *
                          </label>
                          <input
                            type="text"
                            value={newPartner.businessName}
                            onChange={(e) =>
                              setNewPartner({ ...newPartner, businessName: e.target.value })
                            }
                            className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-text-primary mb-1">
                            TRN / Tax ID *
                          </label>
                          <input
                            type="text"
                            value={newPartner.taxId}
                            onChange={(e) =>
                              setNewPartner({ ...newPartner, taxId: e.target.value })
                            }
                            placeholder="e.g., 100123456789003"
                            className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            required
                          />
                        </div>

                        <div className="col-span-2">
                          <label className="block text-sm font-medium text-text-primary mb-1">
                            Business Address *
                          </label>
                          <textarea
                            value={newPartner.businessAddress}
                            onChange={(e) =>
                              setNewPartner({ ...newPartner, businessAddress: e.target.value })
                            }
                            rows={2}
                            className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            required
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-text-primary mb-1">
                            Email
                          </label>
                          <input
                            type="email"
                            value={newPartner.businessEmail}
                            onChange={(e) =>
                              setNewPartner({ ...newPartner, businessEmail: e.target.value })
                            }
                            className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                          />
                        </div>

                        <div>
                          <label className="block text-sm font-medium text-text-primary mb-1">
                            Phone
                          </label>
                          <input
                            type="tel"
                            value={newPartner.businessPhone}
                            onChange={(e) =>
                              setNewPartner({ ...newPartner, businessPhone: e.target.value })
                            }
                            className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Branding Section */}
                    <div className="space-y-4 border-t border-border-muted pt-4">
                      <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                        <IconPhoto className="h-4 w-4" />
                        Branding
                      </Typography>

                      <div>
                        <label className="block text-sm font-medium text-text-primary mb-1">
                          Logo URL
                        </label>
                        <input
                          type="url"
                          value={newPartner.logoUrl}
                          onChange={(e) =>
                            setNewPartner({ ...newPartner, logoUrl: e.target.value })
                          }
                          placeholder="https://example.com/logo.png"
                          className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                        />
                        {newPartner.logoUrl && (
                          <div className="mt-2 p-2 bg-fill-muted rounded-lg inline-block">
                            <Image
                              src={newPartner.logoUrl}
                              alt="Logo preview"
                              width={48}
                              height={48}
                              className="max-h-12 w-auto object-contain"
                              unoptimized
                            />
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Payment Configuration Section */}
                    <div className="space-y-4 border-t border-border-muted pt-4">
                      <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                        <IconCreditCard className="h-4 w-4" />
                        Payment Configuration
                      </Typography>

                      <Typography variant="bodyXs" colorRole="muted">
                        Select payment methods available for this partner (can enable both)
                      </Typography>

                      <div className="flex flex-col gap-4">
                        {/* Bank Transfer Checkbox */}
                        <label className="flex items-center gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newPartner.enableBankTransfer}
                            onChange={(e) =>
                              setNewPartner({
                                ...newPartner,
                                enableBankTransfer: e.target.checked,
                              })
                            }
                            className="h-4 w-4 rounded border-border-primary text-text-primary focus:ring-text-primary"
                          />
                          <span className="text-sm font-medium">Bank Transfer</span>
                        </label>

                        {/* Payment Link Checkbox */}
                        <label className="flex items-center gap-3 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={newPartner.enablePaymentLink}
                            onChange={(e) =>
                              setNewPartner({
                                ...newPartner,
                                enablePaymentLink: e.target.checked,
                              })
                            }
                            className="h-4 w-4 rounded border-border-primary text-text-primary focus:ring-text-primary"
                          />
                          <span className="text-sm font-medium">Payment Link</span>
                        </label>
                      </div>

                      {newPartner.enableBankTransfer && (
                        <div className="grid grid-cols-2 gap-3 p-4 bg-fill-muted/50 rounded-lg">
                          <div>
                            <label className="block text-xs text-text-muted mb-1">Bank Name</label>
                            <input
                              type="text"
                              value={newPartner.paymentDetails.bankName || ''}
                              onChange={(e) =>
                                setNewPartner({
                                  ...newPartner,
                                  paymentDetails: {
                                    ...newPartner.paymentDetails,
                                    bankName: e.target.value,
                                  },
                                })
                              }
                              className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-text-muted mb-1">Account Name</label>
                            <input
                              type="text"
                              value={newPartner.paymentDetails.accountName || ''}
                              onChange={(e) =>
                                setNewPartner({
                                  ...newPartner,
                                  paymentDetails: {
                                    ...newPartner.paymentDetails,
                                    accountName: e.target.value,
                                  },
                                })
                              }
                              className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-text-muted mb-1">Account Number</label>
                            <input
                              type="text"
                              value={newPartner.paymentDetails.accountNumber || ''}
                              onChange={(e) =>
                                setNewPartner({
                                  ...newPartner,
                                  paymentDetails: {
                                    ...newPartner.paymentDetails,
                                    accountNumber: e.target.value,
                                  },
                                })
                              }
                              className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-text-muted mb-1">IBAN</label>
                            <input
                              type="text"
                              value={newPartner.paymentDetails.iban || ''}
                              onChange={(e) =>
                                setNewPartner({
                                  ...newPartner,
                                  paymentDetails: {
                                    ...newPartner.paymentDetails,
                                    iban: e.target.value,
                                  },
                                })
                              }
                              className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-text-muted mb-1">SWIFT/BIC</label>
                            <input
                              type="text"
                              value={newPartner.paymentDetails.swiftBic || ''}
                              onChange={(e) =>
                                setNewPartner({
                                  ...newPartner,
                                  paymentDetails: {
                                    ...newPartner.paymentDetails,
                                    swiftBic: e.target.value,
                                  },
                                })
                              }
                              className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                            />
                          </div>
                        </div>
                      )}

                      {newPartner.enablePaymentLink && (
                        <div className="p-4 bg-fill-muted/50 rounded-lg">
                          <label className="block text-xs text-text-muted mb-1">Payment URL</label>
                          <input
                            type="url"
                            value={newPartner.paymentDetails.paymentUrl || ''}
                            onChange={(e) =>
                              setNewPartner({
                                ...newPartner,
                                paymentDetails: {
                                  ...newPartner.paymentDetails,
                                  paymentUrl: e.target.value,
                                },
                              })
                            }
                            placeholder="https://pay.partner.com/..."
                            className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                          />
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end gap-2 pt-4 border-t border-border-muted">
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setIsCreateDialogOpen(false)}
                      >
                        <ButtonContent>Cancel</ButtonContent>
                      </Button>
                      <Button
                        type="submit"
                        variant="default"
                        colorRole="brand"
                        isDisabled={isCreating}
                      >
                        <ButtonContent>
                          {isCreating ? 'Creating...' : 'Add Distributor'}
                        </ButtonContent>
                      </Button>
                    </div>
                  </form>
                </DialogContent>
              </Dialog>
            </>
          }
        />

        {/* Filters */}
        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="flex flex-wrap gap-2">
              {(['all', 'active', 'inactive', 'suspended'] as const).map((status) => (
                <Button
                  key={status}
                  variant={statusFilter === status ? 'default' : 'outline'}
                  colorRole={statusFilter === status ? 'brand' : 'primary'}
                  size="sm"
                  onClick={() => setStatusFilter(status)}
                >
                  <ButtonContent>
                    {status.charAt(0).toUpperCase() + status.slice(1)}
                  </ButtonContent>
                </Button>
              ))}
            </div>

            <div className="relative">
              <IconSearch className="text-text-muted absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Search by business name..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="bg-background-primary border-border-primary text-text-primary placeholder:text-text-muted w-full rounded-lg border px-10 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <Typography variant="bodySm" className="text-text-muted">
              {isLoading ? 'Loading...' : `${partners.length} distributors found`}
            </Typography>
          </CardContent>
        </Card>

        {/* Partners List */}
        {isLoading ? (
          <Card>
            <CardContent className="p-6">
              <Typography variant="bodyMd" className="text-text-muted text-center">
                Loading partners...
              </Typography>
            </CardContent>
          </Card>
        ) : partners.length === 0 ? (
          <Card>
            <CardContent className="p-6">
              <Typography variant="bodyMd" className="text-text-muted text-center">
                No distributors found. Click &quot;Add Distributor&quot; to create one.
              </Typography>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {partners.map((partner) => (
              <Card key={partner.id}>
                <CardContent className="p-6">
                  <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                    {/* Partner Info */}
                    <div className="flex-1 space-y-3">
                      <div className="flex items-center gap-3">
                        {partner.logoUrl && (
                          <Image
                            src={partner.logoUrl}
                            alt={partner.businessName}
                            width={40}
                            height={40}
                            className="h-10 w-10 object-contain rounded"
                            unoptimized
                          />
                        )}
                        <div>
                          <div className="flex items-center gap-2">
                            <Typography variant="headingSm">{partner.businessName}</Typography>
                            {getStatusBadge(partner.status)}
                          </div>
                          {partner.taxId && (
                            <Typography variant="bodyXs" colorRole="muted" className="flex items-center gap-1">
                              <IconReceipt className="h-3 w-3" />
                              TRN: {partner.taxId}
                            </Typography>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-sm">
                        {partner.businessAddress && (
                          <div className="flex items-start gap-1.5 text-text-muted">
                            <IconMapPin className="h-3.5 w-3.5 mt-0.5 flex-shrink-0" />
                            <span className="text-xs">{partner.businessAddress}</span>
                          </div>
                        )}
                        {partner.businessEmail && (
                          <div className="flex items-center gap-1.5 text-text-muted">
                            <span className="text-xs">{partner.businessEmail}</span>
                          </div>
                        )}
                        {partner.businessPhone && (
                          <div className="flex items-center gap-1.5 text-text-muted">
                            <IconPhone className="h-3.5 w-3.5" />
                            <span className="text-xs">{partner.businessPhone}</span>
                          </div>
                        )}
                      </div>

                      {/* Payment Config Status */}
                      {partner.paymentDetails && (
                        <div className="flex items-center gap-2 flex-wrap">
                          {(partner.paymentDetails.bankName || partner.paymentDetails.iban || partner.paymentDetails.accountNumber) && (
                            <span className="bg-text-primary/10 text-text-primary border border-text-primary inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium">
                              Bank Transfer
                            </span>
                          )}
                          {partner.paymentDetails.paymentUrl && (
                            <span className="bg-fill-success/10 text-text-success border border-border-success inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium">
                              Payment Link
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Actions Section */}
                    <div className="flex-shrink-0 space-y-3">
                      {/* Edit & Delete Distributor Buttons */}
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleEditPartner(partner)}
                          className="flex-1"
                        >
                          <ButtonContent iconLeft={IconCreditCard}>Edit Details</ButtonContent>
                        </Button>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button
                              size="sm"
                              variant="outline"
                              colorRole="danger"
                              isDisabled={isDeletingPartner}
                              title="Delete Distributor"
                            >
                              <ButtonContent iconLeft={IconTrash} />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Delete Distributor</AlertDialogTitle>
                              <AlertDialogDescription>
                                Are you sure you want to permanently delete{' '}
                                <strong>{partner.businessName}</strong>? This will also delete all
                                associated API keys. Any quotes linked to this distributor will have
                                their distributor reference removed.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancel</AlertDialogCancel>
                              <AlertDialogAction
                                onClick={() => deletePartner({ partnerId: partner.id })}
                                className="bg-red-600 hover:bg-red-700"
                              >
                                Delete Distributor
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>

                      {/* API Keys Section */}
                      <div className="space-y-2">
                        <div className="flex items-center gap-2">
                          <Typography variant="bodySm" className="font-medium">
                            API Keys ({partner.apiKeyCount})
                          </Typography>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleCreateApiKey(partner.id)}
                          >
                            <ButtonContent iconLeft={IconKey}>Generate Key</ButtonContent>
                          </Button>
                        </div>

                        {partner.apiKeys && partner.apiKeys.length > 0 && (
                          <div className="space-y-1">
                            {partner.apiKeys.map((key) => (
                              <div
                                key={key.id}
                                className={`flex items-center justify-between gap-4 rounded-lg px-3 py-2 text-sm ${
                                  key.isRevoked
                                    ? 'bg-fill-muted/30 opacity-60'
                                    : 'bg-fill-muted/50'
                                }`}
                              >
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs">{key.keyPrefix}...</span>
                                  <span className="text-text-muted">{key.name}</span>
                                  {key.isRevoked && (
                                    <span className="bg-fill-danger/10 text-text-danger border border-border-danger inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium">
                                      Revoked
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1">
                                  {/* Revoke button - only show for active keys */}
                                  {!key.isRevoked && (
                                    <AlertDialog>
                                      <AlertDialogTrigger asChild>
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          colorRole="danger"
                                          isDisabled={isRevoking}
                                          title="Revoke API Key"
                                        >
                                          <ButtonContent iconLeft={IconLock} />
                                        </Button>
                                      </AlertDialogTrigger>
                                      <AlertDialogContent>
                                        <AlertDialogHeader>
                                          <AlertDialogTitle>Revoke API Key</AlertDialogTitle>
                                          <AlertDialogDescription>
                                            Are you sure you want to revoke this API key? Any integrations
                                            using this key will immediately stop working.
                                          </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                                          <AlertDialogAction
                                            onClick={() => revokeApiKey({ apiKeyId: key.id })}
                                            className="bg-red-600 hover:bg-red-700"
                                          >
                                            Revoke Key
                                          </AlertDialogAction>
                                        </AlertDialogFooter>
                                      </AlertDialogContent>
                                    </AlertDialog>
                                  )}
                                  {/* Delete button - show for all keys */}
                                  <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        colorRole="danger"
                                        isDisabled={isDeletingKey}
                                        title="Delete API Key"
                                      >
                                        <ButtonContent iconLeft={IconTrash} />
                                      </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                      <AlertDialogHeader>
                                        <AlertDialogTitle>Delete API Key</AlertDialogTitle>
                                        <AlertDialogDescription>
                                          Are you sure you want to permanently delete this API key?
                                          This action cannot be undone.
                                        </AlertDialogDescription>
                                      </AlertDialogHeader>
                                      <AlertDialogFooter>
                                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                                        <AlertDialogAction
                                          onClick={() => deleteApiKey({ apiKeyId: key.id })}
                                          className="bg-red-600 hover:bg-red-700"
                                        >
                                          Delete Key
                                        </AlertDialogAction>
                                      </AlertDialogFooter>
                                    </AlertDialogContent>
                                  </AlertDialog>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}

        {/* Edit Distributor Dialog */}
        <Dialog open={isEditDialogOpen} onOpenChange={setIsEditDialogOpen}>
          <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Edit Distributor</DialogTitle>
              <DialogDescription>
                Update distributor details and payment configuration
              </DialogDescription>
            </DialogHeader>

            {editingPartner && (
              <div className="space-y-6 mt-4">
                {/* Business Details */}
                <div className="space-y-4">
                  <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                    <IconBuilding className="h-4 w-4" />
                    Business Details
                  </Typography>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2">
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        Business Name
                      </label>
                      <input
                        type="text"
                        value={editingPartner.businessName}
                        onChange={(e) =>
                          setEditingPartner({ ...editingPartner, businessName: e.target.value })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        TRN / Tax ID
                      </label>
                      <input
                        type="text"
                        value={editingPartner.taxId}
                        onChange={(e) =>
                          setEditingPartner({ ...editingPartner, taxId: e.target.value })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        Commission Rate (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={editingPartner.commissionRate}
                        onChange={(e) =>
                          setEditingPartner({
                            ...editingPartner,
                            commissionRate: parseFloat(e.target.value) || 0,
                          })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </div>

                    <div className="col-span-2">
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        Business Address
                      </label>
                      <textarea
                        value={editingPartner.businessAddress}
                        onChange={(e) =>
                          setEditingPartner({ ...editingPartner, businessAddress: e.target.value })
                        }
                        rows={2}
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        Email
                      </label>
                      <input
                        type="email"
                        value={editingPartner.businessEmail}
                        onChange={(e) =>
                          setEditingPartner({ ...editingPartner, businessEmail: e.target.value })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        Phone
                      </label>
                      <input
                        type="tel"
                        value={editingPartner.businessPhone}
                        onChange={(e) =>
                          setEditingPartner({ ...editingPartner, businessPhone: e.target.value })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </div>
                  </div>
                </div>

                {/* Branding */}
                <div className="space-y-4 border-t border-border-muted pt-4">
                  <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                    <IconPhoto className="h-4 w-4" />
                    Branding
                  </Typography>

                  <div>
                    <label className="block text-sm font-medium text-text-primary mb-1">
                      Logo URL
                    </label>
                    <input
                      type="url"
                      value={editingPartner.logoUrl}
                      onChange={(e) =>
                        setEditingPartner({ ...editingPartner, logoUrl: e.target.value })
                      }
                      placeholder="https://example.com/logo.png"
                      className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                    />
                    {editingPartner.logoUrl && (
                      <div className="mt-2 p-2 bg-fill-muted rounded-lg inline-block">
                        <Image
                          src={editingPartner.logoUrl}
                          alt="Logo preview"
                          width={48}
                          height={48}
                          className="max-h-12 w-auto object-contain"
                          unoptimized
                        />
                      </div>
                    )}
                  </div>
                </div>

                {/* PCO Pricing Configuration */}
                <div className="space-y-4 border-t border-border-muted pt-4">
                  <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                    <IconReceipt className="h-4 w-4" />
                    Private Client Order Pricing
                  </Typography>

                  <Typography variant="bodyXs" colorRole="muted">
                    Configure duty, VAT, and logistics rates applied when this distributor is
                    assigned to a private client order
                  </Typography>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        Duty Rate (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={editingPartner.pcoDutyRatePct}
                        placeholder="5"
                        onChange={(e) =>
                          setEditingPartner({
                            ...editingPartner,
                            pcoDutyRatePct: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                      <Typography variant="bodyXs" colorRole="muted" className="mt-1">
                        Blank uses the default (5%)
                      </Typography>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        VAT Rate (%)
                      </label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.1"
                        value={editingPartner.pcoVatRatePct}
                        placeholder="5"
                        onChange={(e) =>
                          setEditingPartner({
                            ...editingPartner,
                            pcoVatRatePct: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                      <Typography variant="bodyXs" colorRole="muted" className="mt-1">
                        Blank uses the default (5%)
                      </Typography>
                    </div>

                    <div>
                      <label className="block text-sm font-medium text-text-primary mb-1">
                        Logistics ($/case)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="1"
                        value={editingPartner.logisticsCostPerCase}
                        placeholder="60"
                        onChange={(e) =>
                          setEditingPartner({
                            ...editingPartner,
                            logisticsCostPerCase: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                      <Typography variant="bodyXs" colorRole="muted" className="mt-1">
                        Blank uses the default ($60/case)
                      </Typography>
                    </div>
                  </div>
                </div>

                {/* Finance Email */}
                <div className="space-y-4 border-t border-border-muted pt-4">
                  <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                    <IconReceipt className="h-4 w-4" />
                    Finance Department
                  </Typography>

                  <Typography variant="bodyXs" colorRole="muted">
                    Email address for proforma invoices when orders are assigned to this distributor
                  </Typography>

                  <div>
                    <label className="block text-sm font-medium text-text-primary mb-1">
                      Finance Email
                    </label>
                    <input
                      type="email"
                      value={editingPartner.financeEmail}
                      onChange={(e) =>
                        setEditingPartner({ ...editingPartner, financeEmail: e.target.value })
                      }
                      placeholder="finance@distributor.com"
                      className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                    />
                    <Typography variant="bodyXs" colorRole="muted" className="mt-1">
                      Proforma invoices will be sent here when orders are assigned
                    </Typography>
                  </div>
                </div>

                <PartnerContactsSection
                  partnerId={editingPartner.id}
                  title="Order email contacts"
                  description="Set the role to Purchasing, Finance or Logistics. Client verification and new orders go to Purchasing; payment collection and confirmation go to Finance; warehouse updates (picked, ready for dispatch) go to Logistics, else Purchasing. With none listed, order emails go to the business email and the people working the order."
                  rolePlaceholder="Role (Purchasing, Finance or Logistics)"
                />

                <WarehouseUpdatesSection partnerId={editingPartner.id} />

                {/* Payment Configuration */}
                <div className="space-y-4 border-t border-border-muted pt-4">
                  <Typography variant="bodySm" className="font-semibold flex items-center gap-2">
                    <IconCreditCard className="h-4 w-4" />
                    Payment Configuration
                  </Typography>

                  <Typography variant="bodyXs" colorRole="muted">
                    Select payment methods available for this partner (can enable both)
                  </Typography>

                  <div className="flex flex-col gap-4">
                    {/* Bank Transfer Checkbox */}
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingPartner.enableBankTransfer}
                        onChange={(e) =>
                          setEditingPartner({
                            ...editingPartner,
                            enableBankTransfer: e.target.checked,
                            paymentDetails: editingPartner.paymentDetails || {},
                          })
                        }
                        className="h-4 w-4 rounded border-border-primary text-text-primary focus:ring-text-primary"
                      />
                      <span className="text-sm font-medium">Bank Transfer</span>
                    </label>

                    {/* Payment Link Checkbox */}
                    <label className="flex items-center gap-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editingPartner.enablePaymentLink}
                        onChange={(e) =>
                          setEditingPartner({
                            ...editingPartner,
                            enablePaymentLink: e.target.checked,
                            paymentDetails: editingPartner.paymentDetails || {},
                          })
                        }
                        className="h-4 w-4 rounded border-border-primary text-text-primary focus:ring-text-primary"
                      />
                      <span className="text-sm font-medium">Payment Link</span>
                    </label>
                  </div>

                  {editingPartner.enableBankTransfer && (
                    <div className="grid grid-cols-2 gap-3 p-4 bg-fill-muted/50 rounded-lg">
                      <div>
                        <label className="block text-xs text-text-muted mb-1">Bank Name</label>
                        <input
                          type="text"
                          value={editingPartner.paymentDetails?.bankName || ''}
                          onChange={(e) =>
                            setEditingPartner({
                              ...editingPartner,
                              paymentDetails: {
                                ...editingPartner.paymentDetails,
                                bankName: e.target.value,
                              },
                            })
                          }
                          className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-text-muted mb-1">Account Name</label>
                        <input
                          type="text"
                          value={editingPartner.paymentDetails?.accountName || ''}
                          onChange={(e) =>
                            setEditingPartner({
                              ...editingPartner,
                              paymentDetails: {
                                ...editingPartner.paymentDetails,
                                accountName: e.target.value,
                              },
                            })
                          }
                          className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-text-muted mb-1">Account Number</label>
                        <input
                          type="text"
                          value={editingPartner.paymentDetails?.accountNumber || ''}
                          onChange={(e) =>
                            setEditingPartner({
                              ...editingPartner,
                              paymentDetails: {
                                ...editingPartner.paymentDetails,
                                accountNumber: e.target.value,
                              },
                            })
                          }
                          className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-text-muted mb-1">IBAN</label>
                        <input
                          type="text"
                          value={editingPartner.paymentDetails?.iban || ''}
                          onChange={(e) =>
                            setEditingPartner({
                              ...editingPartner,
                              paymentDetails: {
                                ...editingPartner.paymentDetails,
                                iban: e.target.value,
                              },
                            })
                          }
                          className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-text-muted mb-1">SWIFT/BIC</label>
                        <input
                          type="text"
                          value={editingPartner.paymentDetails?.swiftBic || ''}
                          onChange={(e) =>
                            setEditingPartner({
                              ...editingPartner,
                              paymentDetails: {
                                ...editingPartner.paymentDetails,
                                swiftBic: e.target.value,
                              },
                            })
                          }
                          className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                        />
                      </div>
                    </div>
                  )}

                  {editingPartner.enablePaymentLink && (
                    <div className="p-4 bg-fill-muted/50 rounded-lg">
                      <label className="block text-xs text-text-muted mb-1">Payment URL</label>
                      <input
                        type="url"
                        value={editingPartner.paymentDetails?.paymentUrl || ''}
                        onChange={(e) =>
                          setEditingPartner({
                            ...editingPartner,
                            paymentDetails: {
                              ...editingPartner.paymentDetails,
                              paymentUrl: e.target.value,
                            },
                          })
                        }
                        placeholder="https://pay.partner.com/..."
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2 pt-4 border-t border-border-muted">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsEditDialogOpen(false)}
                  >
                    <ButtonContent>Cancel</ButtonContent>
                  </Button>
                  <Button
                    type="button"
                    variant="default"
                    colorRole="brand"
                    onClick={handleSavePartner}
                    isDisabled={isUpdating}
                  >
                    <ButtonContent>{isUpdating ? 'Saving...' : 'Save Changes'}</ButtonContent>
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>

        {/* Generate API Key Dialog */}
        <Dialog open={isApiKeyDialogOpen} onOpenChange={setIsApiKeyDialogOpen}>
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {generatedApiKey ? 'API Key Generated' : 'Generate API Key'}
              </DialogTitle>
              <DialogDescription>
                {generatedApiKey
                  ? "Copy this key now. You won't be able to see it again!"
                  : 'Create a new API key for this partner'}
              </DialogDescription>
            </DialogHeader>

            {generatedApiKey ? (
              <div className="space-y-4 mt-4">
                <div className="rounded-lg bg-fill-muted p-4">
                  <div className="flex items-center justify-between gap-2">
                    <code className="text-sm font-mono break-all">{generatedApiKey}</code>
                    <Button size="sm" variant="outline" onClick={handleCopyApiKey}>
                      <ButtonContent iconLeft={IconCopy}>
                        {copied ? 'Copied!' : 'Copy'}
                      </ButtonContent>
                    </Button>
                  </div>
                </div>
                <div className="bg-fill-warning/10 border border-border-warning rounded-lg p-3">
                  <Typography variant="bodySm" className="text-text-warning">
                    Save this key securely. It will only be shown once.
                  </Typography>
                </div>
                {keyEmail && (
                  <div className="space-y-2">
                    <Typography variant="bodySm" className="font-medium">
                      Email to the client
                    </Typography>
                    <Typography variant="bodyXs" colorRole="muted" className="block">
                      The key, how to connect, the endpoints this key can read and the documentation
                      links. Open it in your email to send, or copy it.
                    </Typography>
                    <label className="flex flex-col gap-1">
                      <span className="text-text-muted text-xs">To</span>
                      <input
                        type="email"
                        value={emailTo}
                        onChange={(e) => setEmailTo(e.target.value)}
                        placeholder="client@example.com"
                        className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                      />
                    </label>
                    <div className="text-text-muted text-xs">
                      Subject: <span className="text-text-primary">{keyEmail.subject}</span>
                    </div>
                    <textarea
                      readOnly
                      value={keyEmail.body}
                      rows={10}
                      className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 font-mono text-xs"
                    />
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={handleCopyEmail}>
                        <ButtonContent iconLeft={IconCopy}>
                          {emailCopied ? 'Copied!' : 'Copy email'}
                        </ButtonContent>
                      </Button>
                      <Button size="sm" variant="outline" onClick={handleOpenEmail}>
                        <ButtonContent iconLeft={IconMail}>Open in email</ButtonContent>
                      </Button>
                    </div>
                  </div>
                )}
                <div className="flex justify-end">
                  <Button
                    variant="default"
                    colorRole="brand"
                    onClick={() => {
                      setIsApiKeyDialogOpen(false);
                      setGeneratedApiKey(null);
                      setGeneratedKeyInfo(null);
                    }}
                  >
                    <ButtonContent>Done</ButtonContent>
                  </Button>
                </div>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (selectedPartnerId) {
                    createApiKey({
                      partnerId: selectedPartnerId,
                      name: newApiKey.name,
                      permissions: newApiKey.permissions,
                    });
                  }
                }}
                className="space-y-4 mt-4"
              >
                <div>
                  <label className="block text-sm font-medium text-text-primary mb-1">
                    Key Name
                  </label>
                  <input
                    type="text"
                    value={newApiKey.name}
                    onChange={(e) => setNewApiKey({ ...newApiKey, name: e.target.value })}
                    placeholder="e.g., POS Integration"
                    className="w-full rounded-lg border border-border-primary bg-background-primary px-3 py-2 text-sm"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-text-primary mb-1">
                    Permissions
                  </label>
                  <div className="space-y-2">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={newApiKey.permissions.includes('read:inventory')}
                        onChange={(e) => {
                          const perms: typeof newApiKey.permissions = e.target.checked
                            ? [...newApiKey.permissions, 'read:inventory']
                            : newApiKey.permissions.filter((p) => p !== 'read:inventory');
                          setNewApiKey({ ...newApiKey, permissions: perms });
                        }}
                        className="rounded"
                      />
                      <span className="text-sm">read:inventory - Access product catalog</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={newApiKey.permissions.includes('read:own_stock')}
                        onChange={(e) => {
                          const perms: typeof newApiKey.permissions = e.target.checked
                            ? [...newApiKey.permissions, 'read:own_stock']
                            : newApiKey.permissions.filter((p) => p !== 'read:own_stock');
                          setNewApiKey({ ...newApiKey, permissions: perms });
                        }}
                        className="rounded"
                      />
                      <span className="text-sm">
                        read:own_stock - This partner&apos;s own stock, movements, sales and reservations
                      </span>
                    </label>
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-4">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setIsApiKeyDialogOpen(false)}
                  >
                    <ButtonContent>Cancel</ButtonContent>
                  </Button>
                  <Button
                    type="submit"
                    variant="default"
                    colorRole="brand"
                    isDisabled={isCreatingKey}
                  >
                    <ButtonContent iconLeft={IconKey}>
                      {isCreatingKey ? 'Generating...' : 'Generate Key'}
                    </ButtonContent>
                  </Button>
                </div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      </div>
    </div>
  );
};

export default DistributorsPage;
