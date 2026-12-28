import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * @deprecated Legacy cell mapping type - kept for backwards compatibility with existing data
 */
interface LegacyCellMapping {
  [key: string]: { row: number; col: number };
}

export const timestamps = {
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { mode: 'date' })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const productSource = pgEnum('product_source', ['cultx', 'local_inventory']);

export const customerType = pgEnum('user_type', ['b2b', 'b2c', 'private_clients']);

export const userRole = pgEnum('user_role', ['user', 'admin', 'wms_operator']);

export const approvalStatus = pgEnum('approval_status', [
  'pending',
  'approved',
  'rejected',
]);

export const quoteStatus = pgEnum('quote_status', [
  'draft',
  'sent',
  'accepted',
  'rejected',
  'expired',
  'buy_request_submitted',
  'under_cc_review',
  'revision_requested',
  'cc_confirmed',
  'awaiting_payment',
  'paid',
  'po_submitted',
  'po_confirmed',
  'delivered',
]);

export const paymentMethod = pgEnum('payment_method', ['bank_transfer', 'link']);

/**
 * @deprecated Legacy sheets table - kept for data preservation, no longer actively used
 */
export const sheets = pgTable('sheets', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  googleSheetId: text('google_sheet_id').notNull().unique(),
  formulaData: jsonb('formula_data').notNull(),
  ...timestamps,
}).enableRLS();

/**
 * @deprecated Legacy pricing models table - kept for data preservation, no longer actively used
 */
export const pricingModels = pgTable(
  'pricing_models',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    isDefaultB2C: boolean('is_default_b2c').notNull().default(false),
    isDefaultB2B: boolean('is_default_b2b').notNull().default(false),
    sheetId: uuid('sheet_id')
      .references(() => sheets.id, { onDelete: 'cascade' })
      .notNull(),
    cellMappings: jsonb('cell_mappings').$type<LegacyCellMapping>().notNull(),
    ...timestamps,
  },
  (table) => [
    // Ensure only one default B2C pricing model
    index('unique_default_b2c')
      .on(table.isDefaultB2C)
      .where(sql`${table.isDefaultB2C} = true`),
    // Ensure only one default B2B pricing model
    index('unique_default_b2b')
      .on(table.isDefaultB2B)
      .where(sql`${table.isDefaultB2B} = true`),
  ],
).enableRLS();

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  role: userRole('role').notNull().default('user'),
  customerType: customerType('customer_type').notNull().default('b2c'),
  isRetailPartner: boolean('is_retail_partner').notNull().default(false),
  isTestUser: boolean('is_test_user').notNull().default(false),
  companyName: text('company_name'),
  companyLogo: text('company_logo'),
  companyAddress: text('company_address'),
  companyPhone: text('company_phone'),
  companyEmail: text('company_email'),
  companyWebsite: text('company_website'),
  companyVatNumber: text('company_vat_number'),
  // Personal address fields (for B2C users)
  addressLine1: text('address_line_1'),
  addressLine2: text('address_line_2'),
  city: text('city'),
  stateProvince: text('state_province'),
  postalCode: text('postal_code'),
  country: text('country'),
  phone: text('phone'),
  // Bank details for commission payouts (B2C users)
  bankDetails: jsonb('bank_details').$type<{
    bankName?: string;
    accountName?: string;
    accountNumber?: string;
    sortCode?: string;
    iban?: string;
    swiftBic?: string;
    branchAddress?: string;
  }>(),
  onboardingCompletedAt: timestamp('onboarding_completed_at', {
    mode: 'date',
  }),
  pricingModelId: uuid('pricing_model_id').references(() => pricingModels.id, {
    onDelete: 'set null',
  }),
  approvalStatus: approvalStatus('approval_status').notNull().default('pending'),
  approvedAt: timestamp('approved_at', { mode: 'date' }),
  approvedBy: uuid('approved_by'),
  termsAcceptedAt: timestamp('terms_accepted_at', { mode: 'date' }),
  // Partner ID for wine partner users (private_clients customer type)
  partnerId: uuid('partner_id'),
  // Notification preferences - which notification types user/admin has disabled
  notificationPreferences: jsonb('notification_preferences').$type<{
    disabledTypes?: string[];
    adminDisabledTypes?: string[];
  }>(),
  /** When this person last opened What's New; later updates show as new */
  whatsNewSeenAt: timestamp('whats_new_seen_at', { mode: 'date' }),

  // Better Auth admin plugin fields
  banned: boolean('banned').default(false),
  banReason: text('ban_reason'),
  banExpires: timestamp('ban_expires', { mode: 'date' }),

  ...timestamps,
});
// Note: No RLS on users - managed by Better Auth

export type User = typeof users.$inferSelect;

export const sessions = pgTable('sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at', {
    mode: 'date',
    withTimezone: true,
  }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  /** If set, this session is an impersonation - the admin who started it */
  impersonatedBy: uuid('impersonated_by').references(() => users.id),
  ...timestamps,
}, (table) => [index('sessions_user_id_idx').on(table.userId)]);
// Note: No RLS on sessions - managed by Better Auth

export type Session = typeof sessions.$inferSelect;

export const accounts = pgTable('accounts', {
  id: uuid('id').primaryKey().defaultRandom(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at', {
    mode: 'date',
    withTimezone: true,
  }),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at', {
    mode: 'date',
    withTimezone: true,
  }),
  scope: text('scope'),
  idToken: text('id_token'),
  password: text('password'),
  ...timestamps,
}, (table) => [index('accounts_user_id_idx').on(table.userId)]);
// Note: No RLS on accounts - managed by Better Auth

export const verifications = pgTable('verifications', {
  id: uuid('id').primaryKey().defaultRandom(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at', {
    mode: 'date',
    withTimezone: true,
  }).notNull(),
  ...timestamps,
});
// Note: No RLS on verifications - managed by Better Auth

export const passkeys = pgTable('passkeys', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name'),
  publicKey: text('public_key').notNull(),
  userId: uuid('user_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  credentialID: text('credential_id').notNull(),
  counter: integer('counter').notNull(),
  deviceType: text('device_type').notNull(),
  backedUp: boolean('backed_up').notNull(),
  transports: text('transports').notNull(),
  aaguid: text('aaguid'),
  ...timestamps,
}, (table) => [index('passkeys_user_id_idx').on(table.userId)]);
// Note: No RLS on passkeys - managed by Better Auth

export const products = pgTable(
  'products',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    lwin18: text('lwin18').notNull().unique(),
    name: text('name').notNull(),
    region: text('region'),
    producer: text('producer'),
    country: text('country'),
    year: integer('year'),
    imageUrl: text('image_url'),
    ...timestamps,
  },
  (table) => [
    index('products_search_idx').using(
      'gin',
      sql`(
        setweight(to_tsvector('english', coalesce(${table.name}, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(${table.producer}, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(${table.lwin18}, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(${table.region}, '')), 'B') ||
        setweight(to_tsvector('english', coalesce(${table.year}::text, '')), 'C')
      )`,
    ),
    index('products_name_trigram_idx').using(
      'gin',
      sql`${table.name} gin_trgm_ops`,
    ),
    index('products_producer_trigram_idx').using(
      'gin',
      sql`${table.producer} gin_trgm_ops`,
    ),
    index('products_lwin_trigram_idx').using(
      'gin',
      sql`${table.lwin18} gin_trgm_ops`,
    ),
  ],
).enableRLS();

export const productOffers = pgTable('product_offers', {
  id: uuid('id').primaryKey().defaultRandom(),
  productId: uuid('product_id')
    .references(() => products.id, { onDelete: 'cascade' })
    .notNull(),
  externalId: text('external_id').notNull().unique(),
  source: productSource('source').notNull(),
  price: doublePrecision('price').notNull().default(0),
  currency: text('currency').notNull(),
  unitCount: integer('unit_count').notNull(),
  unitSize: text('unit_size').notNull(),
  availableQuantity: integer('available_quantity').notNull(),
  ...timestamps,
}, (table) => [index('product_offers_product_id_idx').on(table.productId)]).enableRLS();

export const adminActivityLogs = pgTable(
  'admin_activity_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    adminId: uuid('admin_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    metadata: jsonb('metadata'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    ...timestamps,
  },
  (table) => [
    index('admin_activity_logs_admin_id_idx').on(table.adminId),
    index('admin_activity_logs_created_at_idx').on(table.createdAt),
    index('admin_activity_logs_action_idx').on(table.action),
  ],
).enableRLS();

export const userActivityLogs = pgTable(
  'user_activity_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    action: text('action').notNull(),
    entityType: text('entity_type'),
    entityId: text('entity_id'),
    metadata: jsonb('metadata'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    ...timestamps,
  },
  (table) => [
    index('user_activity_logs_user_id_idx').on(table.userId),
    index('user_activity_logs_created_at_idx').on(table.createdAt),
    index('user_activity_logs_action_idx').on(table.action),
  ],
).enableRLS();

export const warehouseSensorReadings = pgTable(
  'warehouse_sensor_readings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sensorId: text('sensor_id').notNull(),
    sensorType: text('sensor_type').notNull(),
    value: doublePrecision('value').notNull(),
    unit: text('unit').notNull(),
    location: text('location'),
    timestamp: timestamp('timestamp', { mode: 'date' }).notNull().defaultNow(),
    metadata: jsonb('metadata'),
  },
  (table) => [
    index('warehouse_sensor_readings_sensor_id_idx').on(table.sensorId),
    index('warehouse_sensor_readings_timestamp_idx').on(table.timestamp),
    index('warehouse_sensor_readings_sensor_type_idx').on(table.sensorType),
  ],
).enableRLS();

export const settings = pgTable('settings', {
  id: uuid('id').primaryKey().defaultRandom(),
  key: text('key').notNull().unique(),
  value: text('value').notNull(),
  ...timestamps,
}).enableRLS();

export type Settings = typeof settings.$inferSelect;

// Partner management enums
export const partnerType = pgEnum('partner_type', [
  'retailer',
  'sommelier',
  'distributor',
  'wine_partner',
  'supplier',
  /**
   * An individual collector on the Private Cellar programme.
   *
   * Distinct from wine_partner, which they were filed under for want of
   * anywhere else: wine_partner carries sourcing, RFQs and the private-orders
   * screens, none of which a collector should see. A collector owns stock in
   * the warehouse and looks at it.
   */
  'private_collector',
]);

export const partnerStatus = pgEnum('partner_status', [
  'active',
  'inactive',
  'suspended',
]);

// Partner profiles for retail partners, sommeliers, distributors
export const partners = pgTable(
  'partners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    // Optional: only used if partner has a platform account (e.g., for API access)
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    type: partnerType('type').notNull(),
    status: partnerStatus('status').notNull().default('active'),
    businessName: text('business_name').notNull(),
    businessAddress: text('business_address'),
    /*
      Where wine actually goes, which is not always where the invoice goes.
      Kept apart from businessAddress so correcting a billing address cannot
      silently reroute a delivery, and so a member can hold a villa here and a
      company address above it.
    */
    deliveryAddress: text('delivery_address'),
    /** Standing access instructions — the gate code, who to ask for */
    deliveryInstructions: text('delivery_instructions'),
    /*
      Emirates ID. The licensed partner delivering on the mainland has to
      establish who is receiving alcohol, so the number and its expiry sit on
      the member's record. The scans themselves live in
      partnerIdentityDocuments and are never handed to a browser directly.
    */
    eidNumber: text('eid_number'),
    eidExpiry: timestamp('eid_expiry', { mode: 'date' }),
    businessPhone: text('business_phone'),
    businessEmail: text('business_email'),
    taxId: text('tax_id'),
    commissionRate: doublePrecision('commission_rate').notNull().default(0),
    notes: text('notes'),
    metadata: jsonb('metadata'),
    // Partner branding
    logoUrl: text('logo_url'),
    brandColor: text('brand_color'),
    // Distributor-specific: requires client verification before order proceeds
    requiresClientVerification: boolean('requires_client_verification')
      .notNull()
      .default(false),
    /**
     * Runs a monthly subscription club (e.g. Cru Wine's Cellar Club). Opens
     * the subscription box tag and the clone tool in this partner's portal, so
     * the partner keys its own monthly boxes and C&C only invoices and
     * fulfils them. Off for every other partner.
     */
    subscriptionsEnabled: boolean('subscriptions_enabled').notNull().default(false),
    /**
     * Distributor-only: the distributor sells each PCO as its own product and
     * must record that product's SKU on the order before it can be marked
     * client-paid (City Drinks). Off for every other partner.
     */
    requiresOrderSku: boolean('requires_order_sku').notNull().default(false),
    // Distributor code for payment references (e.g., 'CD', 'TBS')
    distributorCode: text('distributor_code'),
    // Finance department email for proforma invoices (distributors only)
    financeEmail: text('finance_email'),
    // Private client pricing configuration
    marginPercentage: doublePrecision('margin_percentage').default(40.6),
    logisticsCostPerCase: doublePrecision('logistics_cost_per_case').default(60),
    pcoDutyRate: doublePrecision('pco_duty_rate').default(0.05),
    pcoVatRate: doublePrecision('pco_vat_rate').default(0.05),
    currencyPreference: text('currency_preference').default('USD'),
    // Payment configuration for licensed partners
    paymentMethod: paymentMethod('payment_method'),
    paymentDetails: jsonb('payment_details').$type<{
      // Bank transfer details
      bankName?: string;
      accountName?: string;
      accountNumber?: string;
      sortCode?: string;
      iban?: string;
      swiftBic?: string;
      reference?: string;
      // Payment link
      paymentUrl?: string;
    }>(),
    // Zoho Books integration
    zohoContactId: text('zoho_contact_id'),
    zohoVendorId: text('zoho_vendor_id'),
    zohoLastSyncAt: timestamp('zoho_last_sync_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('partners_user_id_idx').on(table.userId),
    index('partners_type_idx').on(table.type),
    index('partners_status_idx').on(table.status),
  ],
).enableRLS();

export type Partner = typeof partners.$inferSelect;

/**
 * Identity documents a member has given us
 *
 * Separate from logisticsDocuments, which hangs off a shipment: this is a
 * person proving who they are, not paperwork about a consignment, and it is
 * read under different rules.
 *
 * fileUrl is a Vercel Blob URL, and Vercel Blob has no private tier — anyone
 * holding the URL can fetch it. So it is never returned to a browser. Reads go
 * through an authenticated route that checks the caller is the member or an
 * admin and streams the bytes back itself.
 */
export const partnerIdentityDocuments = pgTable(
  'partner_identity_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    /** 'emirates_id_front', 'emirates_id_back', 'passport' */
    documentType: text('document_type').notNull(),
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull().default(0),
    uploadedBy: uuid('uploaded_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('partner_identity_documents_partner_idx').on(table.partnerId),
    /* One current copy of each side. Replacing overwrites rather than piles up. */
    uniqueIndex('partner_identity_documents_unique_idx').on(
      table.partnerId,
      table.documentType,
    ),
  ],
).enableRLS();

export type PartnerIdentityDocument =
  typeof partnerIdentityDocuments.$inferSelect;

/**
 * Partner member roles for access control
 */
export const partnerMemberRole = pgEnum('partner_member_role', [
  'owner',
  'member',
  'viewer',
]);

/**
 * Partner members - links users to partners (distributors, retailers, etc.)
 * Enables multiple staff members to access a partner's data
 */
export const partnerMembers = pgTable(
  'partner_members',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    role: partnerMemberRole('role').notNull().default('member'),
    addedBy: uuid('added_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('partner_members_partner_id_idx').on(table.partnerId),
    index('partner_members_user_id_idx').on(table.userId),
  ],
).enableRLS();

export type PartnerMember = typeof partnerMembers.$inferSelect;

/**
 * Partner contacts - named contacts at a partner company for RFQ notifications
 * Allows sending RFQs to specific people instead of the company's general email
 */
export const partnerContacts = pgTable(
  'partner_contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    email: text('email').notNull(),
    role: text('role'), // e.g., "Buyer", "Operations Manager"
    phone: text('phone'),
    isPrimary: boolean('is_primary').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('partner_contacts_partner_id_idx').on(table.partnerId),
    index('partner_contacts_email_idx').on(table.email),
  ],
).enableRLS();

export type PartnerContact = typeof partnerContacts.$inferSelect;

export const quotes = pgTable(
  'quotes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    status: quoteStatus('status').notNull().default('draft'),
    lineItems: jsonb('line_items').notNull(),
    quoteData: jsonb('quote_data').notNull(),
    clientName: text('client_name'),
    clientEmail: text('client_email'),
    clientCompany: text('client_company'),
    notes: text('notes'),
    currency: text('currency').notNull().default('USD'),
    totalUsd: doublePrecision('total_usd').notNull(),
    totalAed: doublePrecision('total_aed'),
    expiresAt: timestamp('expires_at', { mode: 'date' }),
    acceptedAt: timestamp('accepted_at', { mode: 'date' }),
    acceptanceNotes: text('acceptance_notes'),
    acceptedBy: uuid('accepted_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    // Buy request tracking
    buyRequestSubmittedAt: timestamp('buy_request_submitted_at', {
      mode: 'date',
    }),
    buyRequestSubmittedBy: uuid('buy_request_submitted_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    buyRequestCount: integer('buy_request_count').notNull().default(0),
    // C&C review tracking
    ccReviewStartedAt: timestamp('cc_review_started_at', { mode: 'date' }),
    ccReviewedBy: uuid('cc_reviewed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ccNotes: text('cc_notes'),
    // Revision tracking
    revisionRequestedAt: timestamp('revision_requested_at', { mode: 'date' }),
    revisionRequestedBy: uuid('revision_requested_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    revisionReason: text('revision_reason'),
    revisionSuggestions: jsonb('revision_suggestions'),
    revisionHistory: jsonb('revision_history'),
    // C&C confirmation
    ccConfirmedAt: timestamp('cc_confirmed_at', { mode: 'date' }),
    ccConfirmedBy: uuid('cc_confirmed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ccConfirmationNotes: text('cc_confirmation_notes'),
    // PO tracking
    poNumber: text('po_number'),
    poSubmittedAt: timestamp('po_submitted_at', { mode: 'date' }),
    poSubmittedBy: uuid('po_submitted_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    poAttachmentUrl: text('po_attachment_url'),
    deliveryLeadTime: text('delivery_lead_time'),
    // PO confirmation
    poConfirmedAt: timestamp('po_confirmed_at', { mode: 'date' }),
    poConfirmedBy: uuid('po_confirmed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    poConfirmationNotes: text('po_confirmation_notes'),
    // Licensed partner payment
    licensedPartnerId: uuid('licensed_partner_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    paymentMethod: paymentMethod('payment_method'),
    paymentDetails: jsonb('payment_details').$type<{
      // Bank transfer details
      bankName?: string;
      accountName?: string;
      accountNumber?: string;
      sortCode?: string;
      iban?: string;
      swiftBic?: string;
      reference?: string;
      // Payment link
      paymentUrl?: string;
    }>(),
    paymentProofUrl: text('payment_proof_url'),
    paymentProofSubmittedAt: timestamp('payment_proof_submitted_at', { mode: 'date' }),
    paidAt: timestamp('paid_at', { mode: 'date' }),
    paidConfirmedBy: uuid('paid_confirmed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    deliveredAt: timestamp('delivered_at', { mode: 'date' }),
    deliveredConfirmedBy: uuid('delivered_confirmed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    // Commission payout tracking (for B2C users)
    commissionPaidOutAt: timestamp('commission_paid_out_at', { mode: 'date' }),
    commissionPaidOutBy: uuid('commission_paid_out_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    commissionPayoutReference: text('commission_payout_reference'),
    commissionPayoutNotes: text('commission_payout_notes'),
    ...timestamps,
  },
  (table) => [
    index('quotes_user_id_idx').on(table.userId),
    index('quotes_created_at_idx').on(table.createdAt),
    index('quotes_status_idx').on(table.status),
  ],
).enableRLS();

export type Quote = typeof quotes.$inferSelect;

// API keys for partner integrations (POS systems, etc.)
export const partnerApiKeys = pgTable(
  'partner_api_keys',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    lastUsedAt: timestamp('last_used_at', { mode: 'date' }),
    expiresAt: timestamp('expires_at', { mode: 'date' }),
    isRevoked: boolean('is_revoked').notNull().default(false),
    revokedAt: timestamp('revoked_at', { mode: 'date' }),
    revokedBy: uuid('revoked_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    permissions: jsonb('permissions').$type<string[]>().notNull().default([]),
    ...timestamps,
  },
  (table) => [
    index('partner_api_keys_partner_id_idx').on(table.partnerId),
    index('partner_api_keys_key_prefix_idx').on(table.keyPrefix),
    index('partner_api_keys_is_revoked_idx').on(table.isRevoked),
  ],
).enableRLS();

export type PartnerApiKey = typeof partnerApiKeys.$inferSelect;

// API request logs for audit and analytics
export const partnerApiRequestLogs = pgTable(
  'partner_api_request_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    apiKeyId: uuid('api_key_id').references(() => partnerApiKeys.id, {
      onDelete: 'set null',
    }),
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    endpoint: text('endpoint').notNull(),
    method: text('method').notNull(),
    statusCode: integer('status_code').notNull(),
    responseTimeMs: integer('response_time_ms'),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    errorMessage: text('error_message'),
    ...timestamps,
  },
  (table) => [
    index('partner_api_request_logs_api_key_id_idx').on(table.apiKeyId),
    index('partner_api_request_logs_partner_id_idx').on(table.partnerId),
    index('partner_api_request_logs_created_at_idx').on(table.createdAt),
    index('partner_api_request_logs_endpoint_idx').on(table.endpoint),
    // Composite index for rate limiting queries
    index('partner_api_request_logs_rate_limit_idx').on(
      table.apiKeyId,
      table.createdAt,
    ),
  ],
).enableRLS();

/**
 * Requests per API key per one-minute window, counted with one atomic
 * upsert so concurrent requests cannot all slip under the limit
 */
export const partnerApiRateLimits = pgTable(
  'partner_api_rate_limits',
  {
    apiKeyId: uuid('api_key_id').notNull(),
    windowStart: timestamp('window_start').notNull(),
    requestCount: integer('request_count').notNull().default(0),
  },
  (table) => [
    uniqueIndex('partner_api_rate_limits_key_window_idx').on(
      table.apiKeyId,
      table.windowStart,
    ),
  ],
).enableRLS();

// ============================================================================
// Notifications
// ============================================================================

export const notificationType = pgEnum('notification_type', [
  'new_user_pending',
  'buy_request_submitted',
  'cc_review_started',
  'quote_confirmed',
  'revision_requested',
  'po_submitted',
  'po_confirmed',
  'po_approved',
  'payment_received',
  'payment_proof_submitted',
  'order_delivered',
  'action_required',
  'po_assigned',
  'status_update',
  // SOURCE RFQ notifications
  'rfq_received',
  'rfq_response_submitted',
  'rfq_deadline_reminder',
  'rfq_quotes_selected',
  // SOURCE PO notifications
  'po_received',
  // SOURCE Supplier Order notifications
  'supplier_order_received',
  'supplier_order_confirmed',
  'supplier_order_updated',
  'supplier_order_rejected',
  'supplier_order_reminder',
  // SOURCE Customer PO notifications (for distributors)
  'customer_po_received',
  'customer_po_orders_generated',
  'customer_po_ready',
  // Logistics notifications
  'shipment_status_changed',
  'document_expired',
  'document_expiring_soon',
  // Private Cellar
  'cellar_wine_received',
  'cellar_release_submitted',
  'cellar_release_quoted',
  'cellar_release_revision',
  // Selling from the pool
  'mandate_offered',
  'mandate_listed',
  'mandate_sent_back',
  /* A 48-hour hold that lapsed before the money arrived */
  'cellar_purchase_expired',
  /* Reserved, paid, confirmed or cancelled: team or member, by event */
  'cellar_purchase_update',
  /* A membership paused or resumed by the team */
  'cellar_membership_update',
  /* A wine a member asked us to find: offered, accepted or declined */
  'cellar_sourcing_update',
  /* An allocation offered to members: interest registered or allocated */
  'cellar_allocation_update',
  /* Someone given access to a cellar, removed from it, or acting in it */
  'cellar_access_update',
  'warehouse_daily_summary',
]);

/**
 * In-app notifications for users
 */
export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'cascade',
    }),
    type: notificationType('type').notNull(),
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityType: text('entity_type'), // e.g., 'quote'
    entityId: uuid('entity_id'), // e.g., quote ID
    actionUrl: text('action_url'), // URL to navigate to when clicked
    isRead: boolean('is_read').notNull().default(false),
    readAt: timestamp('read_at', { mode: 'date' }),
    metadata: jsonb('metadata'), // Additional data as needed
    ...timestamps,
  },
  (table) => [
    index('notifications_user_id_idx').on(table.userId),
    index('notifications_user_id_is_read_idx').on(table.userId, table.isRead),
    index('notifications_created_at_idx').on(table.createdAt),
    index('notifications_partner_id_idx').on(table.partnerId),
  ],
).enableRLS();

export type Notification = typeof notifications.$inferSelect;

// ============================================================================
// Pricing Calculator
// ============================================================================

export const pricingSessionStatus = pgEnum('pricing_session_status', [
  'draft',
  'mapped',
  'calculated',
  'exported',
]);

/**
 * LWIN reference database for wine identification
 * Used for optional product lookup and enrichment in pricing calculator
 */
export const lwinReference = pgTable(
  'lwin_reference',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    lwin: text('lwin').notNull().unique(),
    displayName: text('display_name'),
    producerTitle: text('producer_title'),
    producerName: text('producer_name'),
    wine: text('wine'),
    country: text('country'),
    region: text('region'),
    subRegion: text('sub_region'),
    colour: text('colour'),
    type: text('type'),
    subType: text('sub_type'),
    vintageConfig: text('vintage_config'),
    ...timestamps,
  },
  (table) => [
    index('lwin_reference_lwin_idx').on(table.lwin),
    index('lwin_reference_display_name_trigram_idx').using(
      'gin',
      sql`${table.displayName} gin_trgm_ops`,
    ),
    index('lwin_reference_wine_trigram_idx').using(
      'gin',
      sql`${table.wine} gin_trgm_ops`,
    ),
    index('lwin_reference_producer_trigram_idx').using(
      'gin',
      sql`${table.producerName} gin_trgm_ops`,
    ),
  ],
).enableRLS();

export type LwinReference = typeof lwinReference.$inferSelect;

/**
 * Pricing calculator sessions
 * Each session represents a supplier sheet being processed
 */
export const pricingSessions = pgTable(
  'pricing_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    status: pricingSessionStatus('status').notNull().default('draft'),

    // Source
    sourceType: text('source_type').notNull(), // 'upload' | 'google_sheet'
    sourceFileName: text('source_file_name'),
    googleSheetId: text('google_sheet_id'),
    rawData: jsonb('raw_data'), // Original parsed rows
    detectedColumns: jsonb('detected_columns'), // Column headers found

    // Column mapping
    columnMapping: jsonb('column_mapping'),

    // Configuration
    calculationVariables: jsonb('calculation_variables').$type<{
      // Currency
      inputCurrency: 'GBP' | 'EUR' | 'USD';
      gbpToUsdRate: number;
      eurToUsdRate: number;
      usdToAedRate: number;

      // Default case config
      defaultCaseConfig?: number;

      // Margin (applied BEFORE freight)
      marginType: 'percentage' | 'absolute';
      marginPercent: number;
      marginAbsolute: number;

      // Freight (per bottle - multiplied by case config)
      freightPerBottle?: number;

      // D2C only
      salesAdvisorMarginPercent: number;
      importDutyPercent: number;
      localCosts: number;
      vatPercent: number;
    }>(),

    // Results
    itemCount: integer('item_count').default(0),
    errors: jsonb('errors'),
    warnings: jsonb('warnings'),

    // Audit
    createdBy: uuid('created_by')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    ...timestamps,
  },
  (table) => [
    index('pricing_sessions_created_by_idx').on(table.createdBy),
    index('pricing_sessions_status_idx').on(table.status),
    index('pricing_sessions_created_at_idx').on(table.createdAt),
  ],
).enableRLS();

export type PricingSession = typeof pricingSessions.$inferSelect;

/**
 * Individual pricing items within a session
 * Each row represents a wine product being priced
 */
export const pricingItems = pgTable(
  'pricing_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    sessionId: uuid('session_id')
      .references(() => pricingSessions.id, { onDelete: 'cascade' })
      .notNull(),

    // Product identification (LWIN optional)
    lwin: text('lwin'),
    productName: text('product_name').notNull(),
    vintage: text('vintage'),
    region: text('region'),
    producer: text('producer'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config'),

    // Input pricing
    ukInBondPrice: doublePrecision('uk_in_bond_price').notNull(),
    inputCurrency: text('input_currency').notNull(), // GBP, EUR, USD

    // B2B Calculated pricing (In-Bond UAE)
    inBondCaseUsd: doublePrecision('in_bond_case_usd'),
    inBondBottleUsd: doublePrecision('in_bond_bottle_usd'),
    inBondCaseAed: doublePrecision('in_bond_case_aed'),
    inBondBottleAed: doublePrecision('in_bond_bottle_aed'),

    // D2C Calculated pricing (Delivered)
    deliveredCaseUsd: doublePrecision('delivered_case_usd'),
    deliveredBottleUsd: doublePrecision('delivered_bottle_usd'),
    deliveredCaseAed: doublePrecision('delivered_case_aed'),
    deliveredBottleAed: doublePrecision('delivered_bottle_aed'),

    // Wine-Searcher market data (optional)
    wsAvgPrice: doublePrecision('ws_avg_price'),
    wsMinPrice: doublePrecision('ws_min_price'),
    wsMaxPrice: doublePrecision('ws_max_price'),
    wsMerchantCount: integer('ws_merchant_count'),
    wsCriticScore: integer('ws_critic_score'),
    wsLink: text('ws_link'),
    wsFetchedAt: timestamp('ws_fetched_at', { mode: 'date' }),

    // Status
    hasWarning: boolean('has_warning').default(false),
    warningMessage: text('warning_message'),

    ...timestamps,
  },
  (table) => [
    index('pricing_items_session_id_idx').on(table.sessionId),
    index('pricing_items_lwin_idx').on(table.lwin),
  ],
).enableRLS();

export type PricingItem = typeof pricingItems.$inferSelect;

// ============================================================================
// Private Client Orders
// ============================================================================

export const privateClientOrderStatus = pgEnum('private_client_order_status', [
  'draft',
  'submitted',
  'under_cc_review',
  'revision_requested',
  'cc_approved',
  // Verification flow (only for distributors that require it, e.g., City Drinks)
  'awaiting_partner_verification', // Partner confirms client is verified with distributor
  'awaiting_distributor_verification', // Distributor verifies client in their system
  'verification_suspended', // Verification failed - partner needs to resolve
  // Payment flow
  'awaiting_client_payment', // Distributor collecting payment from client
  'awaiting_payment_verification', // Partner confirmed payment, awaiting distributor verification
  'client_paid', // Client paid, distributor raises PO to C&C
  'awaiting_distributor_payment',
  'distributor_paid',
  'awaiting_partner_payment',
  'partner_paid',
  // Delivery scheduling flow
  'scheduling_delivery', // Distributor is trying to contact client
  'delivery_scheduled', // Delivery date confirmed with client
  // Fulfillment flow
  'stock_in_transit',
  'with_distributor',
  'out_for_delivery',
  'delivered',
  'cancelled',
]);

export const orderItemSource = pgEnum('order_item_source', [
  'partner_local',
  'partner_airfreight',
  'cc_inventory',
  'manual',
]);

export const orderItemStockStatus = pgEnum('order_item_stock_status', [
  'pending',
  'confirmed',
  'in_transit_to_cc',
  'at_cc_bonded',
  'at_cc_ready_for_dispatch',
  'in_transit_to_distributor',
  'at_distributor',
  'delivered',
]);

export const privateClientDocumentType = pgEnum('private_client_document_type', [
  'partner_invoice',
  'cc_invoice',
  'distributor_invoice',
  'payment_proof',
  'proof_of_delivery',
  'partner_sales_order',
]);

export const documentExtractionStatus = pgEnum('document_extraction_status', [
  'pending',
  'processing',
  'completed',
  'failed',
]);

/**
 * Private client orders - main order record
 */
export const privateClientOrders = pgTable(
  'private_client_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderNumber: text('order_number').notNull().unique(),

    /**
     * What the order's bottles become on the owner's statement (Index 3.0):
     * client_sale (sold to a private client), owner_delivery (a cellar
     * member's own wine delivered to them, not a sale), partner_samples
     * (the partner's own samples or entertaining, not a sale), cellar_sale.
     */
    orderKind: text('order_kind').notNull().default('client_sale'),

    // Partner who created the order (wine partner) - nullable for admin-created orders
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'restrict',
    }),

    // Assigned distributor (mainland partner like City Drinks)
    distributorId: uuid('distributor_id').references(() => partners.id, {
      onDelete: 'set null',
    }),

    // Client reference (from privateClientContacts)
    clientId: uuid('client_id'),

    // Client info (denormalized for quick access)
    clientName: text('client_name').notNull(),
    clientEmail: text('client_email'),
    clientPhone: text('client_phone'),
    clientAddress: text('client_address'),
    deliveryNotes: text('delivery_notes'),

    // Order status
    status: privateClientOrderStatus('status').notNull().default('draft'),

    // Pricing (all in USD, with AED conversion)
    subtotalUsd: doublePrecision('subtotal_usd').notNull().default(0),
    dutyUsd: doublePrecision('duty_usd').notNull().default(0),
    vatUsd: doublePrecision('vat_usd').notNull().default(0),
    logisticsUsd: doublePrecision('logistics_usd').notNull().default(0),
    totalUsd: doublePrecision('total_usd').notNull().default(0),
    totalAed: doublePrecision('total_aed'),
    usdToAedRate: doublePrecision('usd_to_aed_rate'),

    // Item counts
    itemCount: integer('item_count').notNull().default(0),
    caseCount: integer('case_count').notNull().default(0),

    // The partner's own reference for the order (their SO number), returned
    // on the partner stock API's sale events
    partnerReference: text('partner_reference'),

    // Notes from each party
    partnerNotes: text('partner_notes'),
    ccNotes: text('cc_notes'),
    distributorNotes: text('distributor_notes'),

    // Workflow timestamps
    submittedAt: timestamp('submitted_at', { mode: 'date' }),
    submittedBy: uuid('submitted_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    ccReviewStartedAt: timestamp('cc_review_started_at', { mode: 'date' }),
    ccReviewedBy: uuid('cc_reviewed_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    revisionRequestedAt: timestamp('revision_requested_at', { mode: 'date' }),
    revisionRequestedBy: uuid('revision_requested_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    revisionReason: text('revision_reason'),

    ccApprovedAt: timestamp('cc_approved_at', { mode: 'date' }),
    ccApprovedBy: uuid('cc_approved_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    distributorAssignedAt: timestamp('distributor_assigned_at', { mode: 'date' }),
    distributorAssignedBy: uuid('distributor_assigned_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),

    // Partner verification step (partner confirms client is verified with distributor)
    partnerVerificationResponse: text('partner_verification_response'), // 'yes', 'no', 'dont_know'
    partnerVerificationAt: timestamp('partner_verification_at', { mode: 'date' }),
    partnerVerificationBy: uuid('partner_verification_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),

    // Distributor verification step (distributor confirms client in their system)
    distributorVerificationResponse: text('distributor_verification_response'), // 'verified', 'not_verified'
    distributorVerificationAt: timestamp('distributor_verification_at', {
      mode: 'date',
    }),
    distributorVerificationBy: uuid('distributor_verification_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    distributorVerificationNotes: text('distributor_verification_notes'),

    // Invoice workflow - distributor uploads, partner acknowledges
    partnerInvoiceAcknowledgedAt: timestamp('partner_invoice_acknowledged_at', {
      mode: 'date',
    }),
    partnerInvoiceAcknowledgedBy: uuid('partner_invoice_acknowledged_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),

    // Payment reference for distributor finance (captured when confirming payment)
    paymentReference: text('payment_reference'),

    // Partner can add notes/proof about client payment
    partnerPaymentNotes: text('partner_payment_notes'),
    partnerPaymentProofUrl: text('partner_payment_proof_url'),

    // Legacy client verification fields (kept for backwards compatibility)
    clientVerifiedAt: timestamp('client_verified_at', { mode: 'date' }),
    clientVerifiedBy: uuid('client_verified_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    clientVerificationNotes: text('client_verification_notes'),

    // Payment timestamps
    clientPaidAt: timestamp('client_paid_at', { mode: 'date' }),
    clientPaymentConfirmedBy: uuid('client_payment_confirmed_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    clientPaymentReference: text('client_payment_reference'),

    // Distributor payment verification (after partner confirms client payment)
    distributorPaymentVerifiedAt: timestamp('distributor_payment_verified_at', {
      mode: 'date',
    }),
    distributorPaymentVerifiedBy: uuid(
      'distributor_payment_verified_by',
    ).references(() => users.id, { onDelete: 'set null' }),

    distributorPaidAt: timestamp('distributor_paid_at', { mode: 'date' }),
    distributorPaymentConfirmedBy: uuid(
      'distributor_payment_confirmed_by',
    ).references(() => users.id, { onDelete: 'set null' }),
    distributorPaymentReference: text('distributor_payment_reference'),

    partnerPaidAt: timestamp('partner_paid_at', { mode: 'date' }),
    partnerPaymentConfirmedBy: uuid('partner_payment_confirmed_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    partnerPaymentReference: text('partner_payment_reference'),

    // Stock movement timestamps
    stockReleasedAt: timestamp('stock_released_at', { mode: 'date' }),
    stockReleasedBy: uuid('stock_released_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    stockReceivedAt: timestamp('stock_received_at', { mode: 'date' }),
    stockReceivedBy: uuid('stock_received_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    // Delivery scheduling
    scheduledDeliveryDate: timestamp('scheduled_delivery_date', { mode: 'date' }),
    scheduledDeliveryAt: timestamp('scheduled_delivery_at', { mode: 'date' }),
    scheduledDeliveryBy: uuid('scheduled_delivery_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    deliveryContactAttempts: jsonb('delivery_contact_attempts').$type<
      Array<{
        attemptedAt: string;
        attemptedBy: string;
        notes: string;
      }>
    >(),

    // Delivery timestamps
    outForDeliveryAt: timestamp('out_for_delivery_at', { mode: 'date' }),
    outForDeliveryBy: uuid('out_for_delivery_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    deliveredAt: timestamp('delivered_at', { mode: 'date' }),
    deliveredConfirmedBy: uuid('delivered_confirmed_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    deliverySignature: text('delivery_signature'), // Base64 signature or URL
    deliveryPhoto: text('delivery_photo'), // Photo proof URL

    cancelledAt: timestamp('cancelled_at', { mode: 'date' }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    cancellationReason: text('cancellation_reason'),

    // Zoho Books integration
    zohoInvoiceId: text('zoho_invoice_id'),
    zohoInvoiceNumber: text('zoho_invoice_number'),
    zohoInvoiceStatus: text('zoho_invoice_status'),
    zohoLastSyncAt: timestamp('zoho_last_sync_at', { mode: 'date' }),

    /*
     * The Zoho sales order raised from this PCO.
     *
     * Until now the two systems were joined only by the PCO number sitting in
     * the sales order's reference_number — a string, readable by a person and
     * by nothing else. Holding the id here makes the link real: the PCO page
     * can show the order it raised, and the button that raises it can refuse to
     * run twice.
     */
    zohoSalesOrderId: text('zoho_salesorder_id'),
    zohoSalesOrderNumber: text('zoho_salesorder_number'),
    zohoSalesOrderCreatedAt: timestamp('zoho_salesorder_created_at', {
      mode: 'date',
    }),

    /**
     * The subscription box this order is, for a partner running a monthly club
     * (Cru Wine's Cellar Club): tier, case size and an optional variant such
     * as "Mix". One order per box is built and checked, then cloned for every
     * member on it — the tag is how an operator finds the right one to clone,
     * and how the month's boxes are counted afterwards. Null on ordinary
     * orders. Values are listed in `_privateClientOrders/constants.ts`.
     */
    subscriptionTier: text('subscription_tier'),
    subscriptionCaseSize: integer('subscription_case_size'),
    subscriptionVariant: text('subscription_variant'),

    /**
     * The distributor's own product for this order. City Drinks sells each
     * PCO as one bundle product named after the PCO number, with its own SKU
     * (`CDR` + 10 digits) — the code their system, their stock feed and our
     * PCO label all use for this delivery. Filled from their daily feed where
     * the bundle already exists, otherwise typed by the distributor when they
     * receive the order; required before the order can be marked client-paid
     * when the distributor has `requiresOrderSku`.
     */
    distributorSku: text('distributor_sku'),
    /** The distributor's reference for the bundle, e.g. City Drinks' "CCPC21" */
    distributorRef: text('distributor_ref'),
    /** Where the SKU came from: 'cd_feed' | 'distributor' | 'admin' */
    distributorSkuSource: text('distributor_sku_source'),
    distributorSkuSetAt: timestamp('distributor_sku_set_at', { mode: 'date' }),
    distributorSkuSetBy: uuid('distributor_sku_set_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    ...timestamps,
  },
  (table) => [
    index('private_client_orders_partner_id_idx').on(table.partnerId),
    index('private_client_orders_distributor_id_idx').on(table.distributorId),
    index('private_client_orders_client_id_idx').on(table.clientId),
    index('private_client_orders_status_idx').on(table.status),
    index('private_client_orders_created_at_idx').on(table.createdAt),
    index('private_client_orders_order_number_idx').on(table.orderNumber),
  ],
).enableRLS();

export type PrivateClientOrder = typeof privateClientOrders.$inferSelect;

/**
 * Private client order line items
 */
export const privateClientOrderItems = pgTable(
  'private_client_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .references(() => privateClientOrders.id, { onDelete: 'cascade' })
      .notNull(),

    // Product references (optional - for inventory items)
    productId: uuid('product_id').references(() => products.id, {
      onDelete: 'set null',
    }),
    productOfferId: uuid('product_offer_id').references(() => productOffers.id, {
      onDelete: 'set null',
    }),

    // Product details (always stored for manual entries and historical record)
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: text('vintage'),
    region: text('region'),
    lwin: text('lwin'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config').default(12),

    /*
      The exact parcel this line must be picked from.

      Normally a pick may be satisfied by any stock of the same wine, vintage
      and size — one bottle of a wine we own is as good as another. It is not
      true of a cellar release: the member owns particular bottles, with a
      particular lot and a particular history, and substituting a neighbouring
      case hands them somebody else's wine. Null on every other kind of order,
      where the usual matching is correct.
    */
    sourceStockId: uuid('source_stock_id'),
    sourceLotNumber: text('source_lot_number'),

    // Stock source and status
    source: orderItemSource('source').notNull().default('manual'),
    stockStatus: orderItemStockStatus('stock_status').notNull().default('pending'),
    stockConfirmedAt: timestamp('stock_confirmed_at', { mode: 'date' }),
    stockExpectedAt: timestamp('stock_expected_at', { mode: 'date' }),
    stockNotes: text('stock_notes'),

    // Quantity and pricing
    quantity: integer('quantity').notNull().default(1),
    pricePerCaseUsd: doublePrecision('price_per_case_usd').notNull(),
    totalUsd: doublePrecision('total_usd').notNull(),

    // Line item notes
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('private_client_order_items_order_id_idx').on(table.orderId),
    index('private_client_order_items_product_id_idx').on(table.productId),
    index('private_client_order_items_source_idx').on(table.source),
    index('private_client_order_items_stock_status_idx').on(table.stockStatus),
  ],
).enableRLS();

export type PrivateClientOrderItem = typeof privateClientOrderItems.$inferSelect;

/**
 * Private client order documents (invoices, payment proofs)
 */
export const privateClientOrderDocuments = pgTable(
  'private_client_order_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .references(() => privateClientOrders.id, { onDelete: 'cascade' })
      .notNull(),

    // Document type
    documentType: privateClientDocumentType('document_type').notNull(),

    // File storage
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull(),
    fileSize: integer('file_size'),
    mimeType: text('mime_type'),

    // Upload info
    uploadedBy: uuid('uploaded_by')
      .references(() => users.id, { onDelete: 'set null' })
      .notNull(),
    uploadedAt: timestamp('uploaded_at', { mode: 'date' }).notNull().defaultNow(),

    // AI extraction
    extractionStatus: documentExtractionStatus('extraction_status')
      .notNull()
      .default('pending'),
    extractedData: jsonb('extracted_data').$type<{
      invoiceNumber?: string;
      invoiceDate?: string;
      totalAmount?: number;
      currency?: string;
      lineItems?: Array<{
        productName?: string;
        quantity?: number;
        unitPrice?: number;
        total?: number;
      }>;
      paymentReference?: string;
      rawText?: string;
    }>(),
    extractionError: text('extraction_error'),
    extractedAt: timestamp('extracted_at', { mode: 'date' }),

    // Matching
    isMatched: boolean('is_matched').notNull().default(false),
    matchedAt: timestamp('matched_at', { mode: 'date' }),
    matchNotes: text('match_notes'),

    ...timestamps,
  },
  (table) => [
    index('private_client_order_documents_order_id_idx').on(table.orderId),
    index('private_client_order_documents_document_type_idx').on(
      table.documentType,
    ),
    index('private_client_order_documents_extraction_status_idx').on(
      table.extractionStatus,
    ),
  ],
).enableRLS();

export type PrivateClientOrderDocument =
  typeof privateClientOrderDocuments.$inferSelect;

/**
 * Private client order activity logs (audit trail)
 */
export const privateClientOrderActivityLogs = pgTable(
  'private_client_order_activity_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .references(() => privateClientOrders.id, { onDelete: 'cascade' })
      .notNull(),

    // Who performed the action
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'set null',
    }),

    // Action details
    action: text('action').notNull(),
    previousStatus: privateClientOrderStatus('previous_status'),
    newStatus: privateClientOrderStatus('new_status'),

    // Additional context
    metadata: jsonb('metadata'),
    notes: text('notes'),

    // Client data access logging (HNWI protection)
    accessedClientData: boolean('accessed_client_data').notNull().default(false),
    clientDataFields: jsonb('client_data_fields').$type<string[]>(),

    // Request info
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),

    ...timestamps,
  },
  (table) => [
    index('private_client_order_activity_logs_order_id_idx').on(table.orderId),
    index('private_client_order_activity_logs_user_id_idx').on(table.userId),
    index('private_client_order_activity_logs_created_at_idx').on(
      table.createdAt,
    ),
    index('private_client_order_activity_logs_action_idx').on(table.action),
  ],
).enableRLS();

/**
 * Manual invoicing of delivered PCO lines
 *
 * Kept beside the order line rather than on it: an order delivered in parts is
 * invoiced in parts, outside Zoho's automatic invoice, and each line needs to
 * say whether it is delivered and waiting for an invoice, or invoiced and
 * against which number — so the same delivery is never invoiced twice. A
 * separate table also means a missed migration cannot break every read of
 * order lines; reads check it exists first.
 */
export const pcoItemInvoicing = pgTable(
  'pco_item_invoicing',
  {
    itemId: uuid('item_id')
      .primaryKey()
      .references(() => privateClientOrderItems.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .references(() => privateClientOrders.id, { onDelete: 'cascade' })
      .notNull(),
    /** pending = delivered, manual invoice still to raise; invoiced = done */
    status: text('status').$type<'pending' | 'invoiced'>().notNull().default('pending'),
    deliveredAt: timestamp('delivered_at', { mode: 'date' }).notNull().defaultNow(),
    deliveredBy: uuid('delivered_by').references(() => users.id, { onDelete: 'set null' }),
    invoiceNumber: text('invoice_number'),
    invoiceDate: timestamp('invoice_date', { mode: 'date' }),
    invoicedAt: timestamp('invoiced_at', { mode: 'date' }),
    invoicedBy: uuid('invoiced_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('pco_item_invoicing_order_idx').on(table.orderId),
    index('pco_item_invoicing_status_idx').on(table.status),
    index('pco_item_invoicing_number_idx').on(table.invoiceNumber),
  ],
).enableRLS();

export type PcoItemInvoicing = typeof pcoItemInvoicing.$inferSelect;

export type PrivateClientOrderActivityLog =
  typeof privateClientOrderActivityLogs.$inferSelect;

/**
 * Private client contacts (CRM for HNWI)
 */
export const privateClientContacts = pgTable(
  'private_client_contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Partner who owns this client relationship
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),

    // Contact details
    name: text('name').notNull(),
    email: text('email'),
    phone: text('phone'),
    addressLine1: text('address_line_1'),
    addressLine2: text('address_line_2'),
    city: text('city'),
    stateProvince: text('state_province'),
    postalCode: text('postal_code'),
    country: text('country'),

    // Preferences
    winePreferences: text('wine_preferences'),
    deliveryInstructions: text('delivery_instructions'),
    paymentNotes: text('payment_notes'),

    // Communication
    notes: text('notes'),

    // Stats (denormalized for quick access)
    totalOrders: integer('total_orders').notNull().default(0),
    totalSpendUsd: doublePrecision('total_spend_usd').notNull().default(0),
    lastOrderAt: timestamp('last_order_at', { mode: 'date' }),

    // City Drinks app verification (required for City Drinks distributor orders)
    cityDrinksVerifiedAt: timestamp('city_drinks_verified_at', { mode: 'date' }),
    cityDrinksVerifiedBy: uuid('city_drinks_verified_by').references(
      () => users.id,
      { onDelete: 'set null' },
    ),
    cityDrinksAccountName: text('city_drinks_account_name'),
    cityDrinksPhone: text('city_drinks_phone'),

    ...timestamps,
  },
  (table) => [
    index('private_client_contacts_partner_id_idx').on(table.partnerId),
    index('private_client_contacts_email_idx').on(table.email),
    index('private_client_contacts_name_trigram_idx').using(
      'gin',
      sql`${table.name} gin_trgm_ops`,
    ),
  ],
).enableRLS();

export type PrivateClientContact = typeof privateClientContacts.$inferSelect;

// ============================================================================
// Pricing Configuration
// ============================================================================

export const pricingModule = pgEnum('pricing_module', [
  'b2b',
  'pco',
  'pocket_cellar',
  'exchange_rates',
]);

/**
 * Global pricing configuration for each commercial model
 * Stores default pricing variables that can be overridden at partner or order level
 */
export const pricingConfig = pgTable(
  'pricing_config',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    module: pricingModule('module').notNull(),
    key: text('key').notNull(), // e.g., 'cc_margin_percent', 'duty_percent', 'vat_percent'
    value: doublePrecision('value').notNull(),
    description: text('description'),
    updatedAt: timestamp('updated_at', { mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('pricing_config_module_idx').on(table.module),
    index('pricing_config_module_key_idx').on(table.module, table.key),
  ],
).enableRLS();

export type PricingConfig = typeof pricingConfig.$inferSelect;

/**
 * Order-level pricing overrides for bespoke PCO pricing
 * When admin approves an order with "Bespoke" pricing, custom variables are stored here
 */
export const orderPricingOverrides = pgTable(
  'order_pricing_overrides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    orderId: uuid('order_id')
      .references(() => privateClientOrders.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    // Bespoke pricing variables
    ccMarginPercent: doublePrecision('cc_margin_percent'), // default 2.5% for PCO
    importDutyPercent: doublePrecision('import_duty_percent'), // default 20%
    transferCostPercent: doublePrecision('transfer_cost_percent'), // default 0.75%
    distributorMarginPercent: doublePrecision('distributor_margin_percent'), // default 7.5%
    vatPercent: doublePrecision('vat_percent'), // default 5%
    /** Handling per bottle for this order alone; null takes the partner's or the standard rate */
    handlingPerBottleUsd: doublePrecision('handling_per_bottle_usd'),
    // Audit
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
  },
  (table) => [index('order_pricing_overrides_order_id_idx').on(table.orderId)],
).enableRLS();

export type OrderPricingOverride = typeof orderPricingOverrides.$inferSelect;

/**
 * Partner-level pricing overrides for bespoke PCO pricing
 * Partners with custom pricing will use these values as defaults for their orders
 */
export const partnerPricingOverrides = pgTable(
  'partner_pricing_overrides',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    // Bespoke pricing variables
    ccMarginPercent: doublePrecision('cc_margin_percent'), // default 2.5% for PCO
    importDutyPercent: doublePrecision('import_duty_percent'), // default 20%
    transferCostPercent: doublePrecision('transfer_cost_percent'), // default 0.75%
    distributorMarginPercent: doublePrecision('distributor_margin_percent'), // default 7.5%
    vatPercent: doublePrecision('vat_percent'), // default 5%
    // Effective date range (optional)
    effectiveFrom: timestamp('effective_from', { mode: 'date' }),
    effectiveUntil: timestamp('effective_until', { mode: 'date' }), // null = indefinite
    // Audit
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
  },
  (table) => [index('partner_pricing_overrides_partner_id_idx').on(table.partnerId)],
).enableRLS();

export type PartnerPricingOverride = typeof partnerPricingOverrides.$inferSelect;

// ============================================================================
// SOURCE Module - RFQ System for Out-of-Stock Items
// ============================================================================

export const sourceRfqStatus = pgEnum('source_rfq_status', [
  'draft',
  'parsing',
  'ready_to_send',
  'sent',
  'collecting',
  'comparing',
  'selecting',
  'client_review', // Admin validating selections with client
  'awaiting_confirmation', // Waiting for partner confirmations
  'confirmed', // All partners have confirmed their quotes
  'quote_generated',
  'closed',
  'cancelled',
]);

export const sourceRfqItemStatus = pgEnum('source_rfq_item_status', [
  'pending',
  'quoted',
  'selected',
  'self_sourced',
  'unsourceable',
  'no_response',
]);

export const sourceRfqPartnerResponseStatus = pgEnum(
  'source_rfq_partner_response_status',
  ['pending', 'viewed', 'in_progress', 'submitted', 'declined', 'expired'],
);

export const sourceRfqQuoteType = pgEnum('source_rfq_quote_type', [
  'exact',
  'alt_vintage', // Same wine, different vintage only
  'alternative', // Completely different product
  'not_available',
]);

export const sourceRfqQuoteConfirmationStatus = pgEnum(
  'source_rfq_quote_confirmation_status',
  [
    'pending', // Confirmation requested, awaiting response
    'confirmed', // Partner confirmed the quote as-is
    'updated', // Partner updated the quote (price/availability changed)
    'rejected', // Partner rejected/can no longer fulfill
    'expired', // Confirmation request expired
  ],
);

/**
 * SOURCE RFQs - main request for quote record
 * Admin creates RFQ from messy client lists, sends to wine partners for pricing
 */
export const sourceRfqs = pgTable(
  'source_rfqs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqNumber: text('rfq_number').notNull().unique(),

    // Metadata
    name: text('name').notNull(),
    description: text('description'),
    status: sourceRfqStatus('status').notNull().default('draft'),

    // Source input
    sourceType: text('source_type').notNull(), // 'excel', 'email_text', 'manual'
    sourceFileName: text('source_file_name'),
    sourceFileUrl: text('source_file_url'),
    rawInputText: text('raw_input_text'),
    parsedAt: timestamp('parsed_at', { mode: 'date' }),
    parsingError: text('parsing_error'),

    // Distributor info (B2B trade customer receiving the final quote)
    distributorName: text('distributor_name'),
    distributorEmail: text('distributor_email'),
    distributorCompany: text('distributor_company'),
    distributorNotes: text('distributor_notes'),

    // Deadlines
    responseDeadline: timestamp('response_deadline', { mode: 'date' }),

    // Counts (denormalized)
    itemCount: integer('item_count').notNull().default(0),
    partnerCount: integer('partner_count').notNull().default(0),
    responseCount: integer('response_count').notNull().default(0),

    // Audit
    createdBy: uuid('created_by')
      .references(() => users.id, { onDelete: 'set null' })
      .notNull(),
    sentAt: timestamp('sent_at', { mode: 'date' }),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    closedAt: timestamp('closed_at', { mode: 'date' }),
    closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'set null' }),

    // Client approval tracking
    clientApprovedAt: timestamp('client_approved_at', { mode: 'date' }),
    clientApprovedBy: uuid('client_approved_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    clientApprovalNotes: text('client_approval_notes'),

    // Partner confirmation tracking
    confirmationRequestedAt: timestamp('confirmation_requested_at', { mode: 'date' }),
    confirmationRequestedBy: uuid('confirmation_requested_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    allConfirmedAt: timestamp('all_confirmed_at', { mode: 'date' }),

    ...timestamps,
  },
  (table) => [
    index('source_rfqs_status_idx').on(table.status),
    index('source_rfqs_created_at_idx').on(table.createdAt),
    index('source_rfqs_created_by_idx').on(table.createdBy),
  ],
).enableRLS();

export type SourceRfq = typeof sourceRfqs.$inferSelect;

/**
 * SOURCE RFQ Items - line items parsed from client request
 */
export const sourceRfqItems = pgTable(
  'source_rfq_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqId: uuid('rfq_id')
      .references(() => sourceRfqs.id, { onDelete: 'cascade' })
      .notNull(),

    // Item details (parsed from input or manually entered)
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: text('vintage'),
    region: text('region'),
    country: text('country'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config'),
    lwin: text('lwin'),

    // Requested quantity
    quantity: integer('quantity').notNull().default(1),
    quantityUnit: text('quantity_unit').notNull().default('cases'), // 'cases' | 'bottles'

    // Original text from source (for reference)
    originalText: text('original_text'),

    // AI parsing confidence (0-1)
    parseConfidence: doublePrecision('parse_confidence'),

    // Status
    status: sourceRfqItemStatus('status').notNull().default('pending'),

    // Selected winning quote
    selectedQuoteId: uuid('selected_quote_id'),
    selectedAt: timestamp('selected_at', { mode: 'date' }),
    selectedBy: uuid('selected_by').references(() => users.id, { onDelete: 'set null' }),

    // Final pricing (after admin adjustment)
    calculatedPriceUsd: doublePrecision('calculated_price_usd'),
    finalPriceUsd: doublePrecision('final_price_usd'),
    priceAdjustedBy: uuid('price_adjusted_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    // Notes
    adminNotes: text('admin_notes'),

    // Sort order
    sortOrder: integer('sort_order').notNull().default(0),

    ...timestamps,
  },
  (table) => [
    index('source_rfq_items_rfq_id_idx').on(table.rfqId),
    index('source_rfq_items_status_idx').on(table.status),
  ],
).enableRLS();

export type SourceRfqItem = typeof sourceRfqItems.$inferSelect;

/**
 * SOURCE RFQ Partners - wine partners assigned to quote on an RFQ
 */
export const sourceRfqPartners = pgTable(
  'source_rfq_partners',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqId: uuid('rfq_id')
      .references(() => sourceRfqs.id, { onDelete: 'cascade' })
      .notNull(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),

    // Response status
    status: sourceRfqPartnerResponseStatus('status').notNull().default('pending'),

    // Tracking
    notifiedAt: timestamp('notified_at', { mode: 'date' }),
    viewedAt: timestamp('viewed_at', { mode: 'date' }),
    submittedAt: timestamp('submitted_at', { mode: 'date' }),
    declinedAt: timestamp('declined_at', { mode: 'date' }),
    declineReason: text('decline_reason'),

    // Partner notes
    partnerNotes: text('partner_notes'),

    // Count of quotes submitted
    quoteCount: integer('quote_count').notNull().default(0),

    // Set when the one deadline reminder for this RFQ has been sent
    deadlineReminderSentAt: timestamp('deadline_reminder_sent_at', { mode: 'date' }),

    ...timestamps,
  },
  (table) => [
    index('source_rfq_partners_rfq_id_idx').on(table.rfqId),
    index('source_rfq_partners_partner_id_idx').on(table.partnerId),
    index('source_rfq_partners_status_idx').on(table.status),
  ],
).enableRLS();

export type SourceRfqPartner = typeof sourceRfqPartners.$inferSelect;

/**
 * SOURCE RFQ Partner Contacts - tracks which contacts were notified for an RFQ
 */
export const sourceRfqPartnerContacts = pgTable(
  'source_rfq_partner_contacts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqPartnerId: uuid('rfq_partner_id')
      .references(() => sourceRfqPartners.id, { onDelete: 'cascade' })
      .notNull(),
    contactId: uuid('contact_id')
      .references(() => partnerContacts.id, { onDelete: 'cascade' })
      .notNull(),
    notifiedAt: timestamp('notified_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('source_rfq_partner_contacts_rfq_partner_id_idx').on(table.rfqPartnerId),
    index('source_rfq_partner_contacts_contact_id_idx').on(table.contactId),
  ],
).enableRLS();

export type SourceRfqPartnerContact = typeof sourceRfqPartnerContacts.$inferSelect;

/**
 * SOURCE RFQ Quotes - partner quotes for individual items
 */
export const sourceRfqQuotes = pgTable(
  'source_rfq_quotes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqId: uuid('rfq_id')
      .references(() => sourceRfqs.id, { onDelete: 'cascade' })
      .notNull(),
    itemId: uuid('item_id')
      .references(() => sourceRfqItems.id, { onDelete: 'cascade' })
      .notNull(),
    rfqPartnerId: uuid('rfq_partner_id')
      .references(() => sourceRfqPartners.id, { onDelete: 'cascade' })
      .notNull(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),

    // Quote type
    quoteType: sourceRfqQuoteType('quote_type').notNull().default('exact'),

    // Quoted vintage - which specific vintage the partner is quoting on
    // (needed when RFQ item has multiple vintages like "2018, 2016, 2013")
    quotedVintage: text('quoted_vintage'),

    // For alternatives: product details
    alternativeProductName: text('alternative_product_name'),
    alternativeProducer: text('alternative_producer'),
    alternativeVintage: text('alternative_vintage'),
    alternativeRegion: text('alternative_region'),
    alternativeCountry: text('alternative_country'),
    alternativeBottleSize: text('alternative_bottle_size'),
    alternativeCaseConfig: integer('alternative_case_config'),
    alternativeLwin: text('alternative_lwin'),
    alternativeReason: text('alternative_reason'),

    // For N/A quotes
    notAvailableReason: text('not_available_reason'),

    // Partner's cost price (what they charge C&C) - nullable for N/A quotes
    costPricePerCaseUsd: doublePrecision('cost_price_per_case_usd'),
    currency: text('currency').notNull().default('USD'),
    caseConfig: text('case_config'),
    bottleSize: text('bottle_size'), // e.g., "750ml", "1.5L", "375ml"
    moq: integer('moq'),

    // Availability
    availableQuantity: integer('available_quantity'),
    leadTimeDays: integer('lead_time_days'),
    stockLocation: text('stock_location'),
    stockCondition: text('stock_condition'),

    // Validity
    validUntil: timestamp('valid_until', { mode: 'date' }),

    // Partner notes
    notes: text('notes'),

    // Selection
    isSelected: boolean('is_selected').notNull().default(false),

    // Confirmation (for selected quotes awaiting partner confirmation)
    confirmationStatus: sourceRfqQuoteConfirmationStatus('confirmation_status'),
    confirmationRequestedAt: timestamp('confirmation_requested_at', { mode: 'date' }),
    confirmedAt: timestamp('confirmed_at', { mode: 'date' }),
    confirmationNotes: text('confirmation_notes'),
    // If partner updates their quote during confirmation
    updatedPriceUsd: doublePrecision('updated_price_usd'),
    updatedAvailableQty: integer('updated_available_qty'),
    updateReason: text('update_reason'),

    ...timestamps,
  },
  (table) => [
    index('source_rfq_quotes_rfq_id_idx').on(table.rfqId),
    index('source_rfq_quotes_item_id_idx').on(table.itemId),
    index('source_rfq_quotes_partner_id_idx').on(table.partnerId),
    index('source_rfq_quotes_is_selected_idx').on(table.isSelected),
    index('source_rfq_quotes_confirmation_status_idx').on(table.confirmationStatus),
  ],
).enableRLS();

export type SourceRfqQuote = typeof sourceRfqQuotes.$inferSelect;

/**
 * SOURCE RFQ Activity Logs - audit trail for RFQ actions
 */
export const sourceRfqActivityLogs = pgTable(
  'source_rfq_activity_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqId: uuid('rfq_id')
      .references(() => sourceRfqs.id, { onDelete: 'cascade' })
      .notNull(),

    // Actor
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),

    // Action
    action: text('action').notNull(),
    previousStatus: sourceRfqStatus('previous_status'),
    newStatus: sourceRfqStatus('new_status'),

    // Context
    metadata: jsonb('metadata'),
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('source_rfq_activity_logs_rfq_id_idx').on(table.rfqId),
    index('source_rfq_activity_logs_created_at_idx').on(table.createdAt),
  ],
).enableRLS();

export type SourceRfqActivityLog = typeof sourceRfqActivityLogs.$inferSelect;

// ============================================================================
// LWIN (Liv-ex Wine Identification Number) Reference Database
// ============================================================================

/**
 * LWIN status enum - whether the LWIN is actively used
 */
export const lwinStatus = pgEnum('lwin_status', ['live', 'obsolete']);

/**
 * LWIN wine colour enum
 */
export const lwinColour = pgEnum('lwin_colour', [
  'red',
  'white',
  'rose',
  'amber',
  'orange',
  'mixed',
]);

/**
 * LWIN wine type enum
 */
export const lwinType = pgEnum('lwin_type', [
  'wine',
  'fortified',
  'spirit',
  'beer',
  'cider',
  'sake',
  'other',
]);

/**
 * LWIN wines reference table - industry standard wine identifiers
 * Data sourced from Liv-ex LWIN database (~208,000 wines)
 */
export const lwinWines = pgTable(
  'lwin_wines',
  {
    // LWIN is the primary key - 7-digit unique identifier
    lwin: text('lwin').primaryKey(),

    // Status
    status: lwinStatus('status').notNull().default('live'),

    // Wine identification
    displayName: text('display_name').notNull(),
    producerTitle: text('producer_title'),
    producerName: text('producer_name'),
    wine: text('wine'),

    // Geography
    country: text('country'),
    region: text('region'),
    subRegion: text('sub_region'),
    site: text('site'),
    parcel: text('parcel'),

    // Wine characteristics
    colour: lwinColour('colour'),
    type: lwinType('type'),
    subType: text('sub_type'),

    // Classification
    designation: text('designation'),
    classification: text('classification'),

    // Vintage info
    vintageConfig: text('vintage_config'),
    firstVintage: text('first_vintage'),
    finalVintage: text('final_vintage'),

    // Metadata
    reference: text('reference'),
    dateAdded: timestamp('date_added', { mode: 'date' }),
    dateUpdated: timestamp('date_updated', { mode: 'date' }),

    ...timestamps,
  },
  (table) => [
    // Regular indexes
    index('lwin_wines_country_idx').on(table.country),
    index('lwin_wines_region_idx').on(table.region),
    index('lwin_wines_colour_idx').on(table.colour),
    index('lwin_wines_status_idx').on(table.status),
    // Trigram indexes for fuzzy matching
    index('lwin_wines_display_name_trigram_idx').using(
      'gin',
      sql`${table.displayName} gin_trgm_ops`,
    ),
    index('lwin_wines_producer_name_trigram_idx').using(
      'gin',
      sql`${table.producerName} gin_trgm_ops`,
    ),
    index('lwin_wines_wine_trigram_idx').using(
      'gin',
      sql`${table.wine} gin_trgm_ops`,
    ),
    // Full-text search index for keyword matching
    index('lwin_wines_fts_idx').using(
      'gin',
      sql`(
        setweight(to_tsvector('english', coalesce(${table.displayName}, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(${table.producerName}, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(${table.wine}, '')), 'A') ||
        setweight(to_tsvector('english', coalesce(${table.region}, '')), 'B') ||
        setweight(to_tsvector('english', coalesce(${table.country}, '')), 'C')
      )`,
    ),
  ],
).enableRLS();

export type LwinWine = typeof lwinWines.$inferSelect;

/**
 * A wine's colour as set by staff, one row per wine (LWIN7), covering every
 * vintage and size. Overrides the Liv-ex colour, and is the only source for
 * our own internal codes, which Liv-ex does not know.
 */
export const productColours = pgTable('product_colours', {
  lwin7: text('lwin7').primaryKey(),
  colour: text('colour').notNull(),
  setBy: uuid('set_by').references(() => users.id, { onDelete: 'set null' }),
  ...timestamps,
}).enableRLS();

// ============================================================================
// SOURCE Module - Purchase Orders (Post-Selection Workflow)
// ============================================================================

export const sourcePurchaseOrderStatus = pgEnum('source_purchase_order_status', [
  'draft',
  'sent',
  'confirmed',
  'partially_confirmed',
  'shipped',
  'delivered',
  'cancelled',
]);

export const sourcePurchaseOrderItemStatus = pgEnum('source_purchase_order_item_status', [
  'pending',
  'confirmed',
  'rejected',
]);

/**
 * SOURCE Purchase Orders - one per partner with selected quotes
 * Generated after admin finalizes RFQ selections
 */
export const sourcePurchaseOrders = pgTable(
  'source_purchase_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqId: uuid('rfq_id')
      .references(() => sourceRfqs.id, { onDelete: 'cascade' })
      .notNull(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'restrict' })
      .notNull(),

    // PO identification
    poNumber: text('po_number').notNull().unique(),
    status: sourcePurchaseOrderStatus('status').notNull().default('draft'),

    // Pricing
    totalAmountUsd: doublePrecision('total_amount_usd'),
    currency: text('currency').notNull().default('USD'),

    // Delivery
    deliveryDate: timestamp('delivery_date', { mode: 'date' }),
    deliveryAddress: text('delivery_address'),
    deliveryInstructions: text('delivery_instructions'),

    // Terms
    paymentTerms: text('payment_terms'),
    notes: text('notes'),

    // PDF
    pdfUrl: text('pdf_url'),

    // Workflow timestamps
    sentAt: timestamp('sent_at', { mode: 'date' }),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    confirmedAt: timestamp('confirmed_at', { mode: 'date' }),
    confirmedBy: uuid('confirmed_by'), // Partner user - no FK as might be external
    confirmationNotes: text('confirmation_notes'),
    estimatedDeliveryDate: timestamp('estimated_delivery_date', { mode: 'date' }),
    shippedAt: timestamp('shipped_at', { mode: 'date' }),
    trackingNumber: text('tracking_number'),
    shippingNotes: text('shipping_notes'),
    deliveredAt: timestamp('delivered_at', { mode: 'date' }),
    deliveryNotes: text('delivery_notes'),
    cancelledAt: timestamp('cancelled_at', { mode: 'date' }),
    cancelledBy: uuid('cancelled_by').references(() => users.id, { onDelete: 'set null' }),
    cancellationReason: text('cancellation_reason'),

    // Audit
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  },
  (table) => [
    index('source_purchase_orders_rfq_id_idx').on(table.rfqId),
    index('source_purchase_orders_partner_id_idx').on(table.partnerId),
    index('source_purchase_orders_status_idx').on(table.status),
    index('source_purchase_orders_po_number_idx').on(table.poNumber),
  ],
).enableRLS();

export type SourcePurchaseOrder = typeof sourcePurchaseOrders.$inferSelect;

/**
 * SOURCE Purchase Order Items - line items from selected quotes
 */
export const sourcePurchaseOrderItems = pgTable(
  'source_purchase_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    poId: uuid('po_id')
      .references(() => sourcePurchaseOrders.id, { onDelete: 'cascade' })
      .notNull(),
    rfqItemId: uuid('rfq_item_id')
      .references(() => sourceRfqItems.id, { onDelete: 'restrict' })
      .notNull(),
    quoteId: uuid('quote_id')
      .references(() => sourceRfqQuotes.id, { onDelete: 'restrict' })
      .notNull(),

    // Product details (denormalized for PO)
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: text('vintage'),
    lwin: text('lwin'),

    // Quantity and pricing
    quantity: integer('quantity').notNull(),
    unitType: text('unit_type').notNull().default('case'), // 'case' | 'bottle'
    caseConfig: integer('case_config'),
    unitPriceUsd: doublePrecision('unit_price_usd').notNull(),
    lineTotalUsd: doublePrecision('line_total_usd').notNull(),

    // Item-level confirmation status
    status: sourcePurchaseOrderItemStatus('status').notNull().default('pending'),
    confirmedAt: timestamp('confirmed_at', { mode: 'date' }),
    rejectionReason: text('rejection_reason'),

    // Notes
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('source_purchase_order_items_po_id_idx').on(table.poId),
    index('source_purchase_order_items_rfq_item_id_idx').on(table.rfqItemId),
    index('source_purchase_order_items_status_idx').on(table.status),
  ],
).enableRLS();

export type SourcePurchaseOrderItem = typeof sourcePurchaseOrderItems.$inferSelect;

// ============================================================================
// SOURCE Module - Market Intelligence (Price Comparison)
// ============================================================================

/**
 * SOURCE Market Prices - historical quote data for market intelligence
 * Updated after quote selections to track market pricing trends
 */
export const sourceMarketPrices = pgTable(
  'source_market_prices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    lwin: text('lwin').notNull().unique(),

    // Price statistics
    avgPriceUsd: doublePrecision('avg_price_usd'),
    minPriceUsd: doublePrecision('min_price_usd'),
    maxPriceUsd: doublePrecision('max_price_usd'),
    quoteCount: integer('quote_count').notNull().default(0),

    // Last quote details
    lastQuotedAt: timestamp('last_quoted_at', { mode: 'date' }),
    lastQuotedBy: uuid('last_quoted_by').references(() => partners.id, {
      onDelete: 'set null',
    }),
    lastQuotePrice: doublePrecision('last_quote_price'),

    ...timestamps,
  },
  (table) => [
    index('source_market_prices_lwin_idx').on(table.lwin),
  ],
).enableRLS();

export type SourceMarketPrice = typeof sourceMarketPrices.$inferSelect;

/**
 * SOURCE Partner Metrics - performance tracking for wine partners
 */
export const sourcePartnerMetrics = pgTable(
  'source_partner_metrics',
  {
    partnerId: uuid('partner_id')
      .primaryKey()
      .references(() => partners.id, { onDelete: 'cascade' }),

    // Response stats
    totalRfqsReceived: integer('total_rfqs_received').notNull().default(0),
    totalRfqsResponded: integer('total_rfqs_responded').notNull().default(0),
    avgResponseTimeHours: doublePrecision('avg_response_time_hours'),

    // Quote stats
    totalQuotesSubmitted: integer('total_quotes_submitted').notNull().default(0),
    totalQuotesWon: integer('total_quotes_won').notNull().default(0),
    totalValueWonUsd: doublePrecision('total_value_won_usd').notNull().default(0),

    // Performance metrics
    responseRate: doublePrecision('response_rate'), // % of RFQs responded to
    winRate: doublePrecision('win_rate'), // % of quotes that were selected
    bestPriceRate: doublePrecision('best_price_rate'), // % of time they had the best price

    // Trends
    lastRfqReceivedAt: timestamp('last_rfq_received_at', { mode: 'date' }),
    lastResponseAt: timestamp('last_response_at', { mode: 'date' }),
    lastWinAt: timestamp('last_win_at', { mode: 'date' }),

    ...timestamps,
  },
  (table) => [
    index('source_partner_metrics_response_rate_idx').on(table.responseRate),
    index('source_partner_metrics_win_rate_idx').on(table.winRate),
  ],
).enableRLS();

export type SourcePartnerMetric = typeof sourcePartnerMetrics.$inferSelect;

// ============================================================================
// SOURCE Module - Wine Synonyms (AI Matching Enhancement)
// ============================================================================

export const wineSynonymType = pgEnum('wine_synonym_type', [
  'producer',
  'grape',
  'region',
  'abbreviation',
]);

/**
 * Wine Synonyms - for enhanced AI matching
 * Maps abbreviations and alternative names to canonical forms
 */
export const wineSynonyms = pgTable(
  'wine_synonyms',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    canonical: text('canonical').notNull(), // e.g., "Domaine de la Romanée-Conti"
    synonym: text('synonym').notNull(), // e.g., "DRC"
    type: wineSynonymType('type').notNull(),
    confidence: doublePrecision('confidence').notNull().default(1.0),
    isVerified: boolean('is_verified').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('wine_synonyms_synonym_idx').on(table.synonym),
    index('wine_synonyms_canonical_idx').on(table.canonical),
    index('wine_synonyms_type_idx').on(table.type),
    index('wine_synonyms_synonym_trigram_idx').using(
      'gin',
      sql`${table.synonym} gin_trgm_ops`,
    ),
  ],
).enableRLS();

export type WineSynonym = typeof wineSynonyms.$inferSelect;

// ============================================================================
// SOURCE Module - Self-Sourcing Workflow
// ============================================================================

export const sourceSelfSourcingStatus = pgEnum('source_self_sourcing_status', [
  'pending',
  'available',
  'ordered',
  'received',
  'cancelled',
]);

export const sourceSelfSourcingSource = pgEnum('source_self_sourcing_source', [
  'inventory',
  'exchange',
  'direct',
  'other',
]);

/**
 * SOURCE Self-Sourcing - tracks C&C self-sourcing for unfulfilled items
 * Used when no partner can supply an item
 */
export const sourceSelfSourcing = pgTable(
  'source_self_sourcing',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rfqItemId: uuid('rfq_item_id')
      .references(() => sourceRfqItems.id, { onDelete: 'cascade' })
      .notNull(),

    // Sourcing details
    source: sourceSelfSourcingSource('source').notNull(),
    sourceDetails: text('source_details'), // e.g., "Liv-ex", "Direct from producer"
    sourceReference: text('source_reference'), // Order/reference number

    // Pricing
    costPriceUsd: doublePrecision('cost_price_usd'),
    quantity: integer('quantity'),

    // Status
    status: sourceSelfSourcingStatus('status').notNull().default('pending'),
    notes: text('notes'),

    // Timestamps
    orderedAt: timestamp('ordered_at', { mode: 'date' }),
    expectedAt: timestamp('expected_at', { mode: 'date' }),
    receivedAt: timestamp('received_at', { mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { mode: 'date' }),

    // Audit
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
    createdBy: uuid('created_by')
      .references(() => users.id, { onDelete: 'set null' })
      .notNull(),
    updatedAt: timestamp('updated_at', { mode: 'date' })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index('source_self_sourcing_rfq_item_id_idx').on(table.rfqItemId),
    index('source_self_sourcing_status_idx').on(table.status),
    index('source_self_sourcing_source_idx').on(table.source),
  ],
).enableRLS();

export type SourceSelfSourcing = typeof sourceSelfSourcing.$inferSelect;

// ============================================================================
// SOURCE Module - Customer Purchase Orders (Incoming POs from Customers)
// ============================================================================

export const sourceCustomerPoStatus = pgEnum('source_customer_po_status', [
  'draft',
  'parsing',
  'matching',
  'matched',
  'reviewing',
  'orders_generated',
  'awaiting_confirmations',
  'confirmed',
  'closed',
  'cancelled',
]);

export const sourceCustomerPoItemStatus = pgEnum('source_customer_po_item_status', [
  'pending_match',
  'matched',
  'unmatched',
  'new_item',
  'ordered',
  'confirmed',
]);

export const sourceCustomerPoItemMatchSource = pgEnum('source_customer_po_item_match_source', [
  'auto',
  'manual',
  'new_item',
]);

export const sourceSupplierOrderStatus = pgEnum('source_supplier_order_status', [
  'draft',
  'sent',
  'pending_confirmation',
  'confirmed',
  'partial',
  'rejected',
  'shipped',
  'delivered',
  'cancelled',
]);

export const sourceSupplierOrderItemConfirmationStatus = pgEnum(
  'source_supplier_order_item_confirmation_status',
  ['pending', 'confirmed', 'updated', 'rejected'],
);

/**
 * SOURCE Customer POs - POs received from B2B customers
 * Tracks customer orders, matches against RFQ quotes, calculates profit
 */
export const sourceCustomerPos = pgTable(
  'source_customer_pos',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Optional link to RFQ (can work standalone too)
    rfqId: uuid('rfq_id').references(() => sourceRfqs.id, { onDelete: 'set null' }),

    // PO identification
    poNumber: text('po_number').notNull(), // Customer's PO number
    ccPoNumber: text('cc_po_number').notNull().unique(), // Our internal reference (CPO-2026-0001)
    status: sourceCustomerPoStatus('status').notNull().default('draft'),

    // Customer info
    customerName: text('customer_name').notNull(),
    customerCompany: text('customer_company'),
    customerEmail: text('customer_email'),
    customerPhone: text('customer_phone'),

    // Source document
    sourceType: text('source_type'), // 'excel', 'pdf', 'manual'
    sourceFileName: text('source_file_name'),
    sourceFileUrl: text('source_file_url'),
    rawContent: text('raw_content'), // For AI parsing reference

    // Pricing summary (calculated)
    totalSellPriceUsd: doublePrecision('total_sell_price_usd').default(0),
    totalBuyPriceUsd: doublePrecision('total_buy_price_usd').default(0),
    totalProfitUsd: doublePrecision('total_profit_usd').default(0),
    profitMarginPercent: doublePrecision('profit_margin_percent').default(0),
    itemCount: integer('item_count').default(0),
    losingItemCount: integer('losing_item_count').default(0),

    // Workflow timestamps
    parsedAt: timestamp('parsed_at', { mode: 'date' }),
    matchedAt: timestamp('matched_at', { mode: 'date' }),
    ordersGeneratedAt: timestamp('orders_generated_at', { mode: 'date' }),
    allConfirmedAt: timestamp('all_confirmed_at', { mode: 'date' }),

    // Notes
    adminNotes: text('admin_notes'),

    // Audit
    createdBy: uuid('created_by')
      .references(() => users.id, { onDelete: 'set null' })
      .notNull(),
    ...timestamps,
  },
  (table) => [
    index('source_customer_pos_status_idx').on(table.status),
    index('source_customer_pos_rfq_id_idx').on(table.rfqId),
    index('source_customer_pos_created_at_idx').on(table.createdAt),
  ],
).enableRLS();

export type SourceCustomerPo = typeof sourceCustomerPos.$inferSelect;

/**
 * SOURCE Customer PO Items - line items parsed from customer PO
 * Matched against RFQ quotes to calculate profit margins
 */
export const sourceCustomerPoItems = pgTable(
  'source_customer_po_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerPoId: uuid('customer_po_id')
      .references(() => sourceCustomerPos.id, { onDelete: 'cascade' })
      .notNull(),

    // Product info (parsed from PO)
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: text('vintage'),
    region: text('region'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config'),
    lwin: text('lwin'),

    // Quantity
    quantity: integer('quantity').notNull(),
    quantityUnit: text('quantity_unit').default('cases'), // 'cases' | 'bottles'

    // Customer pricing (sell side - what customer pays us)
    sellPricePerBottleUsd: doublePrecision('sell_price_per_bottle_usd'),
    sellPricePerCaseUsd: doublePrecision('sell_price_per_case_usd'),
    sellLineTotalUsd: doublePrecision('sell_line_total_usd'),

    // Matched quote (buy side - our cost)
    matchedRfqItemId: uuid('matched_rfq_item_id').references(() => sourceRfqItems.id, {
      onDelete: 'set null',
    }),
    matchedQuoteId: uuid('matched_quote_id').references(() => sourceRfqQuotes.id, {
      onDelete: 'set null',
    }),
    matchSource: sourceCustomerPoItemMatchSource('match_source'),
    matchConfidence: doublePrecision('match_confidence'),

    // Cost pricing (from matched quote or manual entry)
    buyPricePerBottleUsd: doublePrecision('buy_price_per_bottle_usd'),
    buyPricePerCaseUsd: doublePrecision('buy_price_per_case_usd'),
    buyLineTotalUsd: doublePrecision('buy_line_total_usd'),

    // Profit calculation
    profitUsd: doublePrecision('profit_usd'),
    profitMarginPercent: doublePrecision('profit_margin_percent'),
    isLosingItem: boolean('is_losing_item').default(false), // buy > sell

    // Status
    status: sourceCustomerPoItemStatus('status').notNull().default('pending_match'),

    // Notes
    adminNotes: text('admin_notes'),
    originalText: text('original_text'), // Original line from parsed document

    // Sort order
    sortOrder: integer('sort_order').default(0),

    ...timestamps,
  },
  (table) => [
    index('source_customer_po_items_customer_po_id_idx').on(table.customerPoId),
    index('source_customer_po_items_status_idx').on(table.status),
    index('source_customer_po_items_matched_quote_id_idx').on(table.matchedQuoteId),
    index('source_customer_po_items_is_losing_item_idx').on(table.isLosingItem),
  ],
).enableRLS();

export type SourceCustomerPoItem = typeof sourceCustomerPoItems.$inferSelect;

/**
 * SOURCE Supplier Orders - orders sent to suppliers/partners (one per partner per customer PO)
 * Generated from customer PO items grouped by winning partner
 */
export const sourceSupplierOrders = pgTable(
  'source_supplier_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    customerPoId: uuid('customer_po_id')
      .references(() => sourceCustomerPos.id, { onDelete: 'cascade' })
      .notNull(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'restrict' })
      .notNull(),

    // Order identification
    orderNumber: text('order_number').notNull().unique(), // SO-2026-0001
    status: sourceSupplierOrderStatus('status').notNull().default('draft'),

    // Totals
    itemCount: integer('item_count').default(0),
    totalAmountUsd: doublePrecision('total_amount_usd').default(0),
    confirmedAmountUsd: doublePrecision('confirmed_amount_usd'),

    // Generated documents
    excelFileUrl: text('excel_file_url'),
    pdfFileUrl: text('pdf_file_url'),

    // Workflow timestamps
    sentAt: timestamp('sent_at', { mode: 'date' }),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    notifiedAt: timestamp('notified_at', { mode: 'date' }),
    viewedAt: timestamp('viewed_at', { mode: 'date' }),
    confirmedAt: timestamp('confirmed_at', { mode: 'date' }),
    confirmedBy: uuid('confirmed_by'), // Partner user (no FK as might be external)

    // Confirmation reminders (capped by the reminder job)
    reminderCount: integer('reminder_count').notNull().default(0),
    lastReminderAt: timestamp('last_reminder_at', { mode: 'date' }),

    // Shipping
    shippedAt: timestamp('shipped_at', { mode: 'date' }),
    trackingNumber: text('tracking_number'),
    deliveredAt: timestamp('delivered_at', { mode: 'date' }),

    // Notes
    adminNotes: text('admin_notes'),
    partnerNotes: text('partner_notes'),

    // Audit
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('source_supplier_orders_customer_po_id_idx').on(table.customerPoId),
    index('source_supplier_orders_partner_id_idx').on(table.partnerId),
    index('source_supplier_orders_status_idx').on(table.status),
  ],
).enableRLS();

export type SourceSupplierOrder = typeof sourceSupplierOrders.$inferSelect;

/**
 * SOURCE Supplier Order Items - line items in orders to suppliers
 * Includes confirmation status for partner response tracking
 */
export const sourceSupplierOrderItems = pgTable(
  'source_supplier_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    supplierOrderId: uuid('supplier_order_id')
      .references(() => sourceSupplierOrders.id, { onDelete: 'cascade' })
      .notNull(),
    customerPoItemId: uuid('customer_po_item_id')
      .references(() => sourceCustomerPoItems.id, { onDelete: 'restrict' })
      .notNull(),
    quoteId: uuid('quote_id').references(() => sourceRfqQuotes.id, { onDelete: 'set null' }),

    // Product details (denormalized for order document)
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: text('vintage'),
    region: text('region'),
    lwin7: text('lwin7'),
    lwin18: text('lwin18'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config'),

    // Quantity and pricing
    quantityCases: integer('quantity_cases').notNull(),
    quantityBottles: integer('quantity_bottles'),
    costPerBottleUsd: doublePrecision('cost_per_bottle_usd'),
    costPerCaseUsd: doublePrecision('cost_per_case_usd').notNull(),
    lineTotalUsd: doublePrecision('line_total_usd').notNull(),

    // Partner confirmation
    confirmationStatus: sourceSupplierOrderItemConfirmationStatus('confirmation_status')
      .notNull()
      .default('pending'),
    confirmedAt: timestamp('confirmed_at', { mode: 'date' }),
    updatedPriceUsd: doublePrecision('updated_price_usd'), // If partner updates price
    updatedQuantity: integer('updated_quantity'), // If partner updates availability
    updateReason: text('update_reason'),
    rejectionReason: text('rejection_reason'),
    partnerNotes: text('partner_notes'),

    // Sort order
    sortOrder: integer('sort_order').default(0),

    ...timestamps,
  },
  (table) => [
    index('source_supplier_order_items_supplier_order_id_idx').on(table.supplierOrderId),
    index('source_supplier_order_items_customer_po_item_id_idx').on(table.customerPoItemId),
    index('source_supplier_order_items_confirmation_status_idx').on(table.confirmationStatus),
  ],
).enableRLS();

export type SourceSupplierOrderItem = typeof sourceSupplierOrderItems.$inferSelect;

// ============================================================================
// Logistics Module
// ============================================================================

/**
 * Shipment direction/type
 */
export const logisticsShipmentType = pgEnum('logistics_shipment_type', [
  'inbound', // Partner to UAE warehouse
  'outbound', // UAE warehouse to client
  're_export', // UAE warehouse to another destination
  'mainland_transfer', // UAE to UAE, e.g. free zone bond to a mainland client
]);

/**
 * Transport mode
 */
export const logisticsTransportMode = pgEnum('logistics_transport_mode', [
  'sea_fcl', // Full container load
  'sea_lcl', // Less than container load
  'air',
  'road',
]);

/**
 * Shipment status pipeline
 */
export const logisticsShipmentStatus = pgEnum('logistics_shipment_status', [
  'draft', // Initial creation
  'booked', // Carrier booking confirmed
  'picked_up', // Cargo collected from origin
  'in_transit', // On the way
  'arrived_port', // Arrived at destination port
  'customs_clearance', // Going through customs
  'cleared', // Customs cleared
  'at_warehouse', // At RAK Port warehouse
  'partially_received', // Some items received, receiving in progress
  'dispatched', // Sent out for delivery (outbound)
  'delivered', // Final delivery complete
  'cancelled', // Cancelled
]);

/**
 * Document types for logistics
 */
export const logisticsDocumentType = pgEnum('logistics_document_type', [
  'bill_of_lading',
  'airway_bill',
  'commercial_invoice',
  /**
   * The supplier's own spreadsheet of the commercial invoice.
   *
   * Same content as the PDF, different source. It is kept as its own type so
   * both can sit on the shipment — and because the spreadsheet is the better
   * one to read figures from: exact numbers, and rows that can be parsed in
   * code rather than reproduced by a model.
   */
  'commercial_invoice_excel',
  'packing_list',
  'certificate_of_origin',
  'customs_declaration',
  'import_permit',
  'export_permit',
  'delivery_note',
  'health_certificate',
  'insurance_certificate',
  'proof_of_delivery',
  'gac_invoice',
  'shipping_invoice',
  'transit_boe',
  're_export_boe',
  'cargo_photo',
  'other',
]);

/**
 * Cost allocation method for landed cost calculation
 */
export const logisticsCostAllocationMethod = pgEnum('logistics_cost_allocation_method', [
  'by_bottle', // Split costs by number of bottles
  'by_weight', // Split costs by weight
  'by_value', // Split costs by declared value
]);

/**
 * Logistics shipments - main shipment tracking table
 */
export const logisticsShipments = pgTable(
  'logistics_shipments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shipmentNumber: text('shipment_number').notNull().unique(),
    name: text('name'),

    /**
     * The rate this shipment's goods were priced at, and where it came from.
     *
     * One rate for the document rather than a rate per line: a supplier
     * invoice is settled at a single rate, and converting each line
     * separately is how 163 lines become 163 manual calculations. Recorded so
     * a landed cost written months ago can still be explained.
     */
    sourceCurrency: text('source_currency'),
    fxRateToUsd: doublePrecision('fx_rate_to_usd'),
    fxRateDate: date('fx_rate_date'),
    /** usd | pegged | live | agreed | unresolved */
    fxRateSource: text('fx_rate_source'),

    /**
     * Whether this shipment's goods are ours to sell.
     *
     * A client's own cellar coming into storage is physically identical to
     * bought stock — same receiving, same locations, same picking — but it
     * must never reach a price sheet. Set here it covers the usual case,
     * where a whole shipment belongs to one owner; individual lines can still
     * differ.
     */
    notForSale: boolean('not_for_sale').notNull().default(false),

    // Shipment type and mode
    type: logisticsShipmentType('type').notNull(),
    transportMode: logisticsTransportMode('transport_mode').notNull(),
    status: logisticsShipmentStatus('status').notNull().default('draft'),

    // Partner (inbound) or Client (outbound)
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'restrict',
    }),
    clientContactId: uuid('client_contact_id').references(() => privateClientContacts.id, {
      onDelete: 'set null',
    }),

    // Origin location
    originCountry: text('origin_country'),
    originCity: text('origin_city'),
    originWarehouse: text('origin_warehouse'),
    /**
     * The supplier's address as it should appear on paperwork leaving us.
     *
     * Distinct from the origin fields, which say where the goods physically
     * left from — frequently a third-party cellar or forwarder rather than the
     * party we bought from. A delivery note naming the cellar as consignor is
     * wrong on the document the supplier files.
     */
    supplierAddress: text('supplier_address'),

    // Destination location
    destinationCountry: text('destination_country'),
    destinationCity: text('destination_city'),
    destinationWarehouse: text('destination_warehouse').default('RAK Port'),

    // Carrier info
    carrierName: text('carrier_name'),
    carrierBookingRef: text('carrier_booking_ref'),
    containerNumber: text('container_number'), // For sea freight
    blNumber: text('bl_number'), // Bill of Lading number
    awbNumber: text('awb_number'), // Airway Bill number
    transitBoeNumber: text('transit_boe_number'), // Transit BOE — customs declaration entering the free zone
    reExportBoeNumber: text('re_export_boe_number'), // Re-Export BOE — customs declaration for FZ-to-mainland transfer

    // Hillebrand integration
    hillebrandShipmentId: integer('hillebrand_shipment_id'),
    hillebrandReference: text('hillebrand_reference'),
    hillebrandLastSync: timestamp('hillebrand_last_sync', { mode: 'date' }),

    // Timeline
    etd: timestamp('etd', { mode: 'date' }), // Estimated Time of Departure
    atd: timestamp('atd', { mode: 'date' }), // Actual Time of Departure
    eta: timestamp('eta', { mode: 'date' }), // Estimated Time of Arrival
    ata: timestamp('ata', { mode: 'date' }), // Actual Time of Arrival
    deliveredAt: timestamp('delivered_at', { mode: 'date' }),

    // Cargo details
    totalCases: integer('total_cases').default(0),
    totalBottles: integer('total_bottles').default(0),
    totalPallets: integer('total_pallets'),
    totalWeightKg: doublePrecision('total_weight_kg'),
    totalVolumeM3: doublePrecision('total_volume_m3'),

    /**
     * What the supplier's own paperwork says it shipped.
     *
     * Kept apart from our figures rather than merged into them, because the
     * whole use of it is the disagreement. Every extraction fault this flow
     * has had — a 75,000ml bottle, a pack read as 675, six cartons invented
     * out of loose bottles — showed up as one number differing from one the
     * supplier had already written down, and none of them was caught, because
     * the document's totals were parsed and then thrown away.
     *
     * Cases and cartons are deliberately separate: eleven cases were billed
     * and twelve cartons travelled, the twelfth being the mixed box holding
     * the ten loose bottles. Neither figure is derivable from the other.
     */
    declaredCases: integer('declared_cases'),
    declaredBottles: integer('declared_bottles'),
    declaredCartons: integer('declared_cartons'),
    declaredPallets: integer('declared_pallets'),
    declaredValue: doublePrecision('declared_value'),
    declaredCurrency: text('declared_currency'),
    /** Where on the document these were read, so a wrong reading is arguable */
    declaredSource: text('declared_source'),
    /** Someone has set the two side by side and accepted them */
    declaredConfirmedAt: timestamp('declared_confirmed_at', { mode: 'date' }),
    declaredConfirmedBy: uuid('declared_confirmed_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    // Cost tracking (what C&C pays)
    freightCostUsd: doublePrecision('freight_cost_usd'),
    insuranceCostUsd: doublePrecision('insurance_cost_usd'),
    originHandlingUsd: doublePrecision('origin_handling_usd'),
    destinationHandlingUsd: doublePrecision('destination_handling_usd'),
    customsClearanceUsd: doublePrecision('customs_clearance_usd'),
    govFeesUsd: doublePrecision('gov_fees_usd'),
    deliveryCostUsd: doublePrecision('delivery_cost_usd'),
    otherCostsUsd: doublePrecision('other_costs_usd'),
    totalLandedCostUsd: doublePrecision('total_landed_cost_usd'),

    // What the client was quoted for the freight, and the margin over the
    // accepted forwarder quote, written when a freight quote is accepted
    clientPriceUsd: doublePrecision('client_price_usd'),
    quotedMarginUsd: doublePrecision('quoted_margin_usd'),

    // Cost allocation method
    costAllocationMethod: logisticsCostAllocationMethod('cost_allocation_method').default(
      'by_bottle',
    ),

    // Consolidation group — share one freight/logistics invoice across shipments
    // (FK to logistics_shipment_groups added in the DB migration).
    groupId: uuid('group_id'),

    // CO2 emissions (from Hillebrand)
    co2EmissionsTonnes: doublePrecision('co2_emissions_tonnes'),

    // Notes
    internalNotes: text('internal_notes'),
    partnerNotes: text('partner_notes'),

    /**
     * The one thing that moves this shipment on next, and who does it.
     *
     * Kept on the shipment so the board, an owner's own list and the morning
     * #logistics post read the same line; it used to live in a Word tracker
     * and in whoever was asked that day.
     */
    nextAction: text('next_action'),
    nextActionOwnerId: uuid('next_action_owner_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    /** The carrier has confirmed the ETA; false while it is an estimate */
    etaConfirmed: boolean('eta_confirmed').notNull().default(false),
    /** When someone last logged news on it; the "no news" clock runs from here */
    lastUpdateAt: timestamp('last_update_at', { mode: 'date' }),

    // Audit
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('logistics_shipments_shipment_number_idx').on(table.shipmentNumber),
    index('logistics_shipments_partner_id_idx').on(table.partnerId),
    index('logistics_shipments_client_contact_id_idx').on(table.clientContactId),
    index('logistics_shipments_status_idx').on(table.status),
    index('logistics_shipments_type_idx').on(table.type),
    index('logistics_shipments_hillebrand_id_idx').on(table.hillebrandShipmentId),
  ],
).enableRLS();

export type LogisticsShipment = typeof logisticsShipments.$inferSelect;

/**
 * Consolidation group — ties several shipments that move together (e.g. one
 * flight / AWB) so a single set of freight & logistics costs can be allocated
 * across all their bottles. Shipments reference this via logistics_shipments.group_id.
 */
export const logisticsShipmentGroups = pgTable(
  'logistics_shipment_groups',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    // AWB / flight / container reference the group shares
    reference: text('reference'),
    notes: text('notes'),

    // Shared costs to spread across every bottle in the group
    freightCostUsd: doublePrecision('freight_cost_usd'),
    insuranceCostUsd: doublePrecision('insurance_cost_usd'),
    originHandlingUsd: doublePrecision('origin_handling_usd'),
    destinationHandlingUsd: doublePrecision('destination_handling_usd'),
    customsClearanceUsd: doublePrecision('customs_clearance_usd'),
    govFeesUsd: doublePrecision('gov_fees_usd'),
    deliveryCostUsd: doublePrecision('delivery_cost_usd'),
    otherCostsUsd: doublePrecision('other_costs_usd'),

    // How the shared costs are split across items
    costAllocationMethod: logisticsCostAllocationMethod('cost_allocation_method').default(
      'by_bottle',
    ),

    // Chargeable weight (kg) from the AWB — used for the $/kg benchmark
    chargeableWeightKg: doublePrecision('chargeable_weight_kg'),

    // Results of the last allocation
    totalLandedCostUsd: doublePrecision('total_landed_cost_usd'),
    totalCases: integer('total_cases').default(0),
    totalBottles: integer('total_bottles').default(0),
    allocatedAt: timestamp('allocated_at', { mode: 'date' }),

    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('logistics_shipment_groups_name_idx').on(table.name)],
);

export type LogisticsShipmentGroup = typeof logisticsShipmentGroups.$inferSelect;

/**
 * A single logistics cost line on a group — one row per invoice charge (freight,
 * collection, customs, handling…). Added as invoices arrive; the group's total
 * logistics is the sum of these. `scope='shared'` lines spread across every
 * bottle in the group; `scope='shipment'` lines (e.g. a per-collection charge)
 * attach to one shipment. Original currency is kept alongside the USD amount.
 */
export const logisticsGroupCostLines = pgTable(
  'logistics_group_cost_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .references(() => logisticsShipmentGroups.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull().default('freight'),
    description: text('description'),
    amount: doublePrecision('amount').notNull(),
    currency: text('currency').notNull().default('USD'),
    fxToUsd: doublePrecision('fx_to_usd').notNull().default(1),
    amountUsd: doublePrecision('amount_usd').notNull(),
    invoiceRef: text('invoice_ref'),
    invoiceDate: timestamp('invoice_date', { mode: 'date' }),
    /** Supplier / vendor that issued the invoice (shown in the ledger header) */
    vendor: text('vendor'),
    // 'shared' spreads across all bottles; 'shipment' attaches to shipmentId
    scope: text('scope').notNull().default('shared'),
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id, {
      onDelete: 'set null',
    }),
    sourceDocument: text('source_document'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('logistics_group_cost_lines_group_id_idx').on(table.groupId)],
);

export type LogisticsGroupCostLine = typeof logisticsGroupCostLines.$inferSelect;

/**
 * A document uploaded once at the consolidation-group level (e.g. the AWB or
 * master freight invoice) that applies to every shipment in the group. Shown
 * on the group page and on each member shipment's Documents tab.
 */
export const logisticsGroupDocuments = pgTable(
  'logistics_group_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    groupId: uuid('group_id')
      .references(() => logisticsShipmentGroups.id, { onDelete: 'cascade' })
      .notNull(),
    documentType: logisticsDocumentType('document_type').notNull().default('other'),
    documentNumber: text('document_number'),
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull(),
    fileSize: integer('file_size'),
    mimeType: text('mime_type'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('logistics_group_documents_group_id_idx').on(table.groupId)],
);

export type LogisticsGroupDocument = typeof logisticsGroupDocuments.$inferSelect;

/**
 * A logistics job: the operator's view of a shipment
 *
 * Kept beside `logistics_shipments` rather than in it, so nothing that already
 * reads shipments depends on these columns. The shipment keeps its SHP number
 * and status for every existing screen; the job adds the number the logistics
 * team works by (EXP-CNC/26/0001), its own stage, and the client and invoice
 * details an export needs.
 */
export const logisticsJobs = pgTable(
  'logistics_jobs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shipmentId: uuid('shipment_id')
      .references(() => logisticsShipments.id, { onDelete: 'cascade' })
      .notNull()
      .unique(),
    /** 'export' now; 'import' when import jobs get numbers */
    kind: text('kind').notNull(),
    jobNumber: text('job_number').notNull().unique(),
    stage: text('stage').notNull(),
    /** Goods moving under bond between emirates, which puts down a movement bond */
    bondedTransfer: boolean('bonded_transfer').notNull().default(false),
    clientName: text('client_name').notNull(),
    /** Set when the client was picked from Zoho rather than typed */
    zohoCustomerId: text('zoho_customer_id'),
    /*
      exportInvoices is declared further down. The reference is lazy, so it
      resolves at runtime; this one error had failed CI's lint step on every
      push, which skipped the Trigger.dev deploy behind it.
    */
    // eslint-disable-next-line @typescript-eslint/no-use-before-define
    exportInvoiceId: uuid('export_invoice_id').references(() => exportInvoices.id, {
      onDelete: 'set null',
    }),
    invoiceNumber: text('invoice_number'),
    invoiceValue: doublePrecision('invoice_value'),
    invoiceCurrency: text('invoice_currency').notNull().default('AED'),
    /** Zoho invoices beyond the first, when one shipment carries several */
    additionalInvoices: jsonb('additional_invoices')
      .$type<{ number: string; value: number | null; currency: string }[]>()
      .notNull()
      .default([]),
    /** Export invoices beyond the first; the first stays in exportInvoiceId */
    additionalExportInvoiceIds: uuid('additional_export_invoice_ids')
      .array()
      .notNull()
      .default(sql`'{}'::uuid[]`),
    /**
     * The day each stage happened, YYYY-MM-DD by stage key. Set to today when
     * the job moves on, and editable, because the team often catches the
     * strip up after the fact.
     */
    stageDates: jsonb('stage_dates').$type<Record<string, string>>().notNull().default({}),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('logistics_jobs_kind_idx').on(table.kind)],
);

export type LogisticsJob = typeof logisticsJobs.$inferSelect;

/**
 * The movement bond on a bonded transfer (e.g. RAK to a Dubai bond)
 *
 * C&C puts down half the goods value and gets it back only by submitting the
 * customs-stamped paperwork within three months. Each step is a date, so the
 * job can say where the money is; `remindersSent` stops a reminder repeating.
 */
export const logisticsMovementBonds = pgTable('logistics_movement_bonds', {
  id: uuid('id').primaryKey().defaultRandom(),
  shipmentId: uuid('shipment_id')
    .references(() => logisticsShipments.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  goodsValue: doublePrecision('goods_value'),
  bondAmount: doublePrecision('bond_amount'),
  currency: text('currency').notNull().default('AED'),
  declarationNumber: text('declaration_number'),
  paidOn: date('paid_on', { mode: 'string' }),
  arrivedOn: date('arrived_on', { mode: 'string' }),
  stampedOn: date('stamped_on', { mode: 'string' }),
  claimSubmittedOn: date('claim_submitted_on', { mode: 'string' }),
  refundedOn: date('refunded_on', { mode: 'string' }),
  refundAmount: doublePrecision('refund_amount'),
  remindersSent: text('reminders_sent').array().notNull().default(sql`'{}'::text[]`),
  ...timestamps,
});

export type LogisticsMovementBond = typeof logisticsMovementBonds.$inferSelect;

/**
 * Native per-shipment logistics cost ledger — one row per invoice charge on a
 * single (non-grouped) shipment. The 8 shipment cost fields are kept in sync as
 * the sum of these lines by category, so landed cost still computes normally.
 */
export const logisticsShipmentCostLines = pgTable(
  'logistics_shipment_cost_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shipmentId: uuid('shipment_id')
      .references(() => logisticsShipments.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull().default('freight'),
    description: text('description'),
    amount: doublePrecision('amount').notNull(),
    currency: text('currency').notNull().default('USD'),
    fxToUsd: doublePrecision('fx_to_usd').notNull().default(1),
    amountUsd: doublePrecision('amount_usd').notNull(),
    invoiceRef: text('invoice_ref'),
    invoiceDate: timestamp('invoice_date', { mode: 'date' }),
    vendor: text('vendor'),
    sourceDocument: text('source_document'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('logistics_shipment_cost_lines_shipment_id_idx').on(table.shipmentId)],
);

export type LogisticsShipmentCostLine = typeof logisticsShipmentCostLines.$inferSelect;

/**
 * Tracks deleted Hillebrand shipment IDs so re-sync does not recreate them
 */
export const logisticsDeletedHillebrandIds = pgTable('logistics_deleted_hillebrand_ids', {
  hillebrandShipmentId: integer('hillebrand_shipment_id').primaryKey(),
  deletedAt: timestamp('deleted_at').defaultNow(),
});

/**
 * Logistics shipment items - products in a shipment
 */
export const logisticsShipmentItems = pgTable(
  'logistics_shipment_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shipmentId: uuid('shipment_id')
      .references(() => logisticsShipments.id, { onDelete: 'cascade' })
      .notNull(),

    // Product reference (optional - can be unlinked)
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),

    // Product details (denormalized for independence)
    productName: text('product_name').notNull(),
    lwin: text('lwin'), // LWIN code - unique SKU identifier
    supplierSku: text('supplier_sku'), // Supplier's own reference code (e.g., W-codes from CRURATED)
    producer: text('producer'),
    vintage: integer('vintage'),
    region: text('region'),
    countryOfOrigin: text('country_of_origin'),

    // Customs
    hsCode: text('hs_code'),

    // Quantity
    cases: integer('cases').notNull(),
    bottlesPerCase: integer('bottles_per_case').default(12),
    bottleSizeMl: integer('bottle_size_ml').default(750),
    totalBottles: integer('total_bottles'), // Calculated

    // Weight/dimensions
    grossWeightKg: doublePrecision('gross_weight_kg'),
    netWeightKg: doublePrecision('net_weight_kg'),

    // Value
    declaredValueUsd: doublePrecision('declared_value_usd'),
    productCostPerBottle: doublePrecision('product_cost_per_bottle'),

    /**
     * What the supplier's document actually said, before any conversion.
     *
     * Kept so the USD figures can be recomputed when the rate is agreed or
     * corrected. Without it a conversion is one-way: the euros are overwritten
     * and the only way back is re-reading the invoice.
     */
    sourceCurrency: text('source_currency'),
    sourceUnitPrice: doublePrecision('source_unit_price'),
    sourceTotal: doublePrecision('source_total'),

    /**
     * Whether this line is ours to sell.
     *
     * Null inherits the shipment, which is what makes a mixed shipment
     * workable: set the shipment once, then correct the handful of lines that
     * differ, rather than ticking a box 165 times.
     */
    notForSale: boolean('not_for_sale'),
    /**
     * Reserved for orders: never listed, but an order may pick it.
     *
     * Only meaningful while the line is not for sale. A line bought for a
     * private client order must stay off every list, yet "held for owner"
     * also refused to hold or pick it, so it could not be packed.
     */
    pickOnly: boolean('pick_only').notNull().default(false),

    // Landed cost allocation (calculated from shipment costs)
    freightAllocated: doublePrecision('freight_allocated'),
    handlingAllocated: doublePrecision('handling_allocated'),
    govFeesAllocated: doublePrecision('gov_fees_allocated'),
    insuranceAllocated: doublePrecision('insurance_allocated'),
    landedCostTotal: doublePrecision('landed_cost_total'),
    landedCostPerBottle: doublePrecision('landed_cost_per_bottle'),

    // Margin analysis
    targetSellingPrice: doublePrecision('target_selling_price'),
    marginPerBottle: doublePrecision('margin_per_bottle'),
    marginPercent: doublePrecision('margin_percent'),

    // Owner override (for consolidated shipments with mixed owners)
    overrideOwnerId: uuid('override_owner_id').references(() => partners.id, { onDelete: 'set null' }),
    overrideOwnerName: text('override_owner_name'),

    // Notes
    notes: text('notes'),

    // Sort order
    sortOrder: integer('sort_order').default(0),

    ...timestamps,
  },
  (table) => [
    index('logistics_shipment_items_shipment_id_idx').on(table.shipmentId),
    index('logistics_shipment_items_product_id_idx').on(table.productId),
  ],
).enableRLS();

export type LogisticsShipmentItem = typeof logisticsShipmentItems.$inferSelect;

/**
 * Logistics documents - files attached to shipments
 */
export const logisticsDocuments = pgTable(
  'logistics_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shipmentId: uuid('shipment_id')
      .references(() => logisticsShipments.id, { onDelete: 'cascade' })
      .notNull(),

    // Document type
    documentType: logisticsDocumentType('document_type').notNull(),
    documentNumber: text('document_number'), // Reference number on document

    // File storage
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull(),
    fileSize: integer('file_size'),
    mimeType: text('mime_type'),

    // Document dates
    issueDate: timestamp('issue_date', { mode: 'date' }),
    expiryDate: timestamp('expiry_date', { mode: 'date' }),

    // Requirements
    isRequired: boolean('is_required').notNull().default(false),
    isVerified: boolean('is_verified').notNull().default(false),
    verifiedBy: uuid('verified_by').references(() => users.id, { onDelete: 'set null' }),
    verifiedAt: timestamp('verified_at', { mode: 'date' }),

    // Upload info (nullable for system-imported documents like Hillebrand sync)
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    uploadedAt: timestamp('uploaded_at', { mode: 'date' }).notNull().defaultNow(),

    // Hillebrand integration
    hillebrandDocumentId: integer('hillebrand_document_id').unique(),
    hillebrandDownloadUrl: text('hillebrand_download_url'),
    hillebrandLastSync: timestamp('hillebrand_last_sync', { mode: 'date' }),

    // AI extraction
    extractionStatus: documentExtractionStatus('extraction_status')
      .notNull()
      .default('pending'),
    extractedData: jsonb('extracted_data').$type<{
      // BOL/AWB fields
      bolNumber?: string;
      awbNumber?: string;
      vesselName?: string;
      voyageNumber?: string;
      portOfLoading?: string;
      portOfDischarge?: string;
      // Invoice fields
      invoiceNumber?: string;
      invoiceDate?: string;
      totalAmount?: number;
      currency?: string;
      // Line items
      lineItems?: Array<{
        productName?: string;
        quantity?: number;
        cases?: number;
        unitPrice?: number;
        total?: number;
        hsCode?: string;
      }>;
      // Cost breakdown (vendor bills)
      costBreakdown?: Array<{
        category?: string;
        description?: string;
        amount?: number;
        currency?: string;
      }>;
      // Other
      rawText?: string;
    }>(),
    extractionError: text('extraction_error'),
    extractedAt: timestamp('extracted_at', { mode: 'date' }),

    // Version tracking (for document updates)
    version: integer('version').notNull().default(1),
    previousVersionId: uuid('previous_version_id'),

    // Notes
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('logistics_documents_shipment_id_idx').on(table.shipmentId),
    index('logistics_documents_document_type_idx').on(table.documentType),
    index('logistics_documents_extraction_status_idx').on(table.extractionStatus),
    index('logistics_documents_expiry_date_idx').on(table.expiryDate),
  ],
).enableRLS();

export type LogisticsDocument = typeof logisticsDocuments.$inferSelect;

/**
 * Invoice status for Hillebrand invoices
 */
export const logisticsInvoiceStatus = pgEnum('logistics_invoice_status', [
  'open',
  'paid',
  'overdue',
  'disputed',
  'cancelled',
]);

/**
 * Logistics invoices - invoices from Hillebrand
 */
export const logisticsInvoices = pgTable(
  'logistics_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Hillebrand integration
    hillebrandInvoiceId: integer('hillebrand_invoice_id').unique(),
    hillebrandLastSync: timestamp('hillebrand_last_sync', { mode: 'date' }),

    // Invoice details
    invoiceNumber: text('invoice_number').notNull(),
    invoiceDate: timestamp('invoice_date', { mode: 'date' }).notNull(),
    paymentDueDate: timestamp('payment_due_date', { mode: 'date' }),
    status: logisticsInvoiceStatus('status').notNull().default('open'),

    // Amounts
    currencyCode: text('currency_code').notNull().default('USD'),
    totalAmount: doublePrecision('total_amount').notNull(),
    openAmount: doublePrecision('open_amount').notNull(),
    paidAmount: doublePrecision('paid_amount').default(0),

    // Payment tracking
    paidAt: timestamp('paid_at', { mode: 'date' }),
    paymentReference: text('payment_reference'),

    // Notes
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('logistics_invoices_invoice_number_idx').on(table.invoiceNumber),
    index('logistics_invoices_status_idx').on(table.status),
    index('logistics_invoices_hillebrand_id_idx').on(table.hillebrandInvoiceId),
    index('logistics_invoices_invoice_date_idx').on(table.invoiceDate),
  ],
).enableRLS();

export type LogisticsInvoice = typeof logisticsInvoices.$inferSelect;

/**
 * Invoice to shipment linkage - one invoice can cover multiple shipments
 */
export const logisticsInvoiceShipments = pgTable(
  'logistics_invoice_shipments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    invoiceId: uuid('invoice_id')
      .references(() => logisticsInvoices.id, { onDelete: 'cascade' })
      .notNull(),
    shipmentId: uuid('shipment_id')
      .references(() => logisticsShipments.id, { onDelete: 'cascade' })
      .notNull(),

    // Optional: portion of invoice allocated to this shipment
    allocatedAmount: doublePrecision('allocated_amount'),

    ...timestamps,
  },
  (table) => [
    index('logistics_invoice_shipments_invoice_id_idx').on(table.invoiceId),
    index('logistics_invoice_shipments_shipment_id_idx').on(table.shipmentId),
  ],
).enableRLS();

export type LogisticsInvoiceShipment = typeof logisticsInvoiceShipments.$inferSelect;

/**
 * Logistics shipment activity logs - audit trail
 */
export const logisticsShipmentActivityLogs = pgTable(
  'logistics_shipment_activity_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shipmentId: uuid('shipment_id')
      .references(() => logisticsShipments.id, { onDelete: 'cascade' })
      .notNull(),

    // Who performed the action
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),

    // Action details
    action: text('action').notNull(), // e.g., 'status_changed', 'document_uploaded', 'cost_updated'
    previousStatus: logisticsShipmentStatus('previous_status'),
    newStatus: logisticsShipmentStatus('new_status'),

    // Additional context
    metadata: jsonb('metadata').$type<{
      documentId?: string;
      documentType?: string;
      costField?: string;
      previousValue?: string | number;
      newValue?: string | number;
      hillebrandEvent?: string;
      [key: string]: unknown;
    }>(),
    notes: text('notes'),

    // Request info
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),

    ...timestamps,
  },
  (table) => [
    index('logistics_shipment_activity_logs_shipment_id_idx').on(table.shipmentId),
    index('logistics_shipment_activity_logs_user_id_idx').on(table.userId),
    index('logistics_shipment_activity_logs_created_at_idx').on(table.createdAt),
    index('logistics_shipment_activity_logs_action_idx').on(table.action),
  ],
).enableRLS();

export type LogisticsShipmentActivityLog = typeof logisticsShipmentActivityLogs.$inferSelect;

/**
 * Logistics rate cards - predefined rates for common routes (e.g., RAK Port fees)
 */
export const logisticsRateCards = pgTable(
  'logistics_rate_cards',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Rate identification
    name: text('name').notNull(), // e.g., "RAK Port Destuffing FCL"
    description: text('description'),

    // Applicability
    transportMode: logisticsTransportMode('transport_mode'),
    originCountry: text('origin_country'),
    destinationWarehouse: text('destination_warehouse'), // e.g., "RAK Port"

    // Rate details
    rateType: text('rate_type').notNull(), // 'per_container', 'per_case', 'per_kg', 'flat'
    rateAmountAed: doublePrecision('rate_amount_aed').notNull(),
    rateAmountUsd: doublePrecision('rate_amount_usd'),
    currency: text('currency').notNull().default('AED'),

    // Container size specifics (for per_container rates)
    containerSize: text('container_size'), // '20', '40', '40HC'

    // Validity
    validFrom: timestamp('valid_from', { mode: 'date' }),
    validTo: timestamp('valid_to', { mode: 'date' }),
    isActive: boolean('is_active').notNull().default(true),

    // Audit
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('logistics_rate_cards_transport_mode_idx').on(table.transportMode),
    index('logistics_rate_cards_destination_warehouse_idx').on(table.destinationWarehouse),
    index('logistics_rate_cards_is_active_idx').on(table.isActive),
  ],
).enableRLS();

export type LogisticsRateCard = typeof logisticsRateCards.$inferSelect;

/** One person at a forwarder who receives quote requests */
export interface ForwarderContact {
  name?: string;
  email: string;
  phone?: string;
  /** What they handle, e.g. "Air quotes" or "Operations" */
  role?: string;
}

/**
 * Freight forwarders that quote for us
 *
 * Built from the quotes themselves rather than set up in advance: saving a
 * quote from a forwarder not yet on file adds it, and the email addresses on
 * its quotes become its contacts. Quotes keep their typed forwarder name too,
 * so a quote from before this list existed still reads as it did.
 */
export const logisticsForwarders = pgTable(
  'logistics_forwarders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull().unique(),
    /** Lower-case domains its people write from, used to match a quote to it */
    emailDomains: text('email_domains').array().notNull().default(sql`'{}'::text[]`),
    contacts: jsonb('contacts').$type<ForwarderContact[]>().notNull().default([]),
    /** Modes it quotes: 'air', 'sea_fcl', 'sea_lcl', 'road'; empty = not stated */
    modes: text('modes').array().notNull().default(sql`'{}'::text[]`),
    /** Countries it collects from, so a new route ticks it even before it has quoted one */
    originCountries: text('origin_countries').array().notNull().default(sql`'{}'::text[]`),
    notes: text('notes'),
    isActive: boolean('is_active').notNull().default(true),
    ...timestamps,
  },
  (table) => [index('logistics_forwarders_active_idx').on(table.isActive)],
);

export type LogisticsForwarder = typeof logisticsForwarders.$inferSelect;

/**
 * Freight quote status for tracking quote lifecycle
 */
export const logisticsQuoteStatus = pgEnum('logistics_quote_status', [
  'draft',
  'pending',
  'accepted',
  'rejected',
  'expired',
]);

/**
 * Logistics freight quotes - quotes from forwarders for shipments
 */
export const logisticsQuotes = pgTable(
  'logistics_quotes',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Reference number
    quoteNumber: text('quote_number').notNull().unique(),

    // Forwarder info
    forwarderName: text('forwarder_name').notNull(),
    forwarderContact: text('forwarder_contact'),
    forwarderEmail: text('forwarder_email'),
    forwarderId: uuid('forwarder_id').references(() => logisticsForwarders.id, {
      onDelete: 'set null',
    }),
    /** The forwarder's own reference for this quote, quoted back when we award it */
    forwarderReference: text('forwarder_reference'),

    // Optional link to shipment
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id, {
      onDelete: 'set null',
    }),

    // Optional link to quote request (FK to logistics_quote_requests added in the DB migration)
    requestId: uuid('request_id'),

    // Route details (for standalone quotes)
    originCountry: text('origin_country'),
    originCity: text('origin_city'),
    destinationCountry: text('destination_country'),
    destinationCity: text('destination_city'),
    transportMode: logisticsTransportMode('transport_mode'),

    // Pricing
    totalPrice: doublePrecision('total_price').notNull(),
    currency: text('currency').notNull().default('USD'),
    /** The total in USD at the rate on the day it was saved, so quotes in different currencies rank */
    totalUsd: doublePrecision('total_usd'),
    fxToUsd: doublePrecision('fx_to_usd'),

    // Transit details
    transitDays: integer('transit_days'),

    // Validity
    validFrom: timestamp('valid_from', { mode: 'date' }),
    validUntil: timestamp('valid_until', { mode: 'date' }),

    // Status
    status: logisticsQuoteStatus('status').notNull().default('pending'),

    // Decision tracking
    acceptedAt: timestamp('accepted_at', { mode: 'date' }),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    rejectedAt: timestamp('rejected_at', { mode: 'date' }),
    rejectedBy: uuid('rejected_by').references(() => users.id, { onDelete: 'set null' }),
    rejectionReason: text('rejection_reason'),

    // Notes
    notes: text('notes'),
    internalNotes: text('internal_notes'),

    // Audit
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('logistics_quotes_quote_number_idx').on(table.quoteNumber),
    index('logistics_quotes_shipment_id_idx').on(table.shipmentId),
    index('logistics_quotes_request_id_idx').on(table.requestId),
    index('logistics_quotes_status_idx').on(table.status),
    index('logistics_quotes_forwarder_idx').on(table.forwarderName),
    index('logistics_quotes_valid_until_idx').on(table.validUntil),
  ],
).enableRLS();

export type LogisticsQuote = typeof logisticsQuotes.$inferSelect;

/**
 * Logistics quote line items - detailed cost breakdown for quotes
 */
export const logisticsQuoteLineItems = pgTable(
  'logistics_quote_line_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    quoteId: uuid('quote_id')
      .references(() => logisticsQuotes.id, { onDelete: 'cascade' })
      .notNull(),

    // Cost category
    category: text('category').notNull(), // 'freight', 'handling', 'customs', 'insurance', etc.
    description: text('description').notNull(),

    // Pricing
    unitPrice: doublePrecision('unit_price'),
    quantity: integer('quantity').default(1),
    total: doublePrecision('total').notNull(),

    // Currency (can override quote currency for specific items)
    currency: text('currency'),

    // Sort order
    sortOrder: integer('sort_order').default(0),

    ...timestamps,
  },
  (table) => [index('logistics_quote_line_items_quote_id_idx').on(table.quoteId)],
).enableRLS();

export type LogisticsQuoteLineItem = typeof logisticsQuoteLineItems.$inferSelect;

// ============================================================================
// LOGISTICS QUOTE REQUESTS
// ============================================================================

/**
 * Status for quote requests
 */
export const logisticsQuoteRequestStatus = pgEnum('logistics_quote_request_status', [
  'pending', // Just created, awaiting logistics team
  'in_progress', // Logistics team is working on it
  'quoted', // Quote(s) have been submitted
  'completed', // Request fulfilled and closed
  'cancelled', // Cancelled by requester
]);

/**
 * Priority levels for quote requests
 */
export const logisticsQuoteRequestPriority = pgEnum('logistics_quote_request_priority', [
  'low',
  'normal',
  'high',
  'urgent',
]);

/**
 * Product types for quote requests
 */
export const logisticsProductType = pgEnum('logistics_product_type', [
  'wine',
  'spirits',
  'beer',
  'mixed',
  'other',
]);

/**
 * Logistics quote requests - sales team requests for freight quotes
 *
 * Workflow:
 * 1. Sales creates a quote request with cargo details
 * 2. Logistics team assigns themselves and works on it
 * 3. Logistics team creates quotes (logisticsQuotes) linked to this request
 * 4. Request is marked as quoted/completed
 */
export const logisticsQuoteRequests = pgTable(
  'logistics_quote_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Reference number (QRQ-YYYY-XXXX)
    requestNumber: text('request_number').notNull().unique(),

    // Status & priority
    status: logisticsQuoteRequestStatus('status').notNull().default('pending'),
    priority: logisticsQuoteRequestPriority('priority').notNull().default('normal'),

    // Requester info
    requestedBy: uuid('requested_by')
      .references(() => users.id, { onDelete: 'set null' })
      .notNull(),
    requestedAt: timestamp('requested_at', { mode: 'date' }).notNull().defaultNow(),

    // Assignment
    assignedTo: uuid('assigned_to').references(() => users.id, { onDelete: 'set null' }),
    assignedAt: timestamp('assigned_at', { mode: 'date' }),

    // Route details
    originCountry: text('origin_country').notNull(),
    originCity: text('origin_city'),
    originWarehouse: text('origin_warehouse'),
    destinationCountry: text('destination_country').notNull(),
    destinationCity: text('destination_city'),
    destinationWarehouse: text('destination_warehouse'),
    transportMode: logisticsTransportMode('transport_mode'),

    // Cargo details
    productType: logisticsProductType('product_type').notNull().default('wine'),
    productDescription: text('product_description'),
    totalCases: integer('total_cases'),
    totalPallets: integer('total_pallets'),
    totalWeightKg: doublePrecision('total_weight_kg'),
    totalVolumeM3: doublePrecision('total_volume_m3'),
    /** Bottles and 75cl equivalents (a magnum counts 2), so a quote reads per bottle */
    totalBottles: integer('total_bottles'),
    total75clEquivalents: doublePrecision('total_75cl_equivalents'),

    // Where the request came from, so it opens with that cargo filled in
    sourceType: text('source_type'), // 'shipment' | 'uk_move' | null when typed in
    sourceId: uuid('source_id'),
    /** The job (SHP shipment) this request is quoted for; every request has one */
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id, { onDelete: 'set null' }),
    /** Who the freight is for: the client quote greets them and can be sent to them */
    clientName: text('client_name'),
    clientEmail: text('client_email'),

    /** The date forwarders are asked to reply by */
    replyBy: timestamp('reply_by', { mode: 'date' }),

    // What the client is quoted, against which forwarder quote, and when the
    // client email was copied
    clientPriceUsd: doublePrecision('client_price_usd'),
    clientQuoteId: uuid('client_quote_id'),
    clientQuotedAt: timestamp('client_quoted_at', { mode: 'date' }),

    // Special requirements
    requiresThermalLiner: boolean('requires_thermal_liner').notNull().default(false),
    requiresTracker: boolean('requires_tracker').notNull().default(false),
    requiresInsurance: boolean('requires_insurance').notNull().default(false),
    temperatureControlled: boolean('temperature_controlled').notNull().default(false),
    minTemperature: doublePrecision('min_temperature'), // in Celsius
    maxTemperature: doublePrecision('max_temperature'), // in Celsius

    // Timing
    targetPickupDate: timestamp('target_pickup_date', { mode: 'date' }),
    targetDeliveryDate: timestamp('target_delivery_date', { mode: 'date' }),
    isFlexibleDates: boolean('is_flexible_dates').notNull().default(true),

    // Notes
    notes: text('notes'),
    internalNotes: text('internal_notes'),

    // Completion
    completedAt: timestamp('completed_at', { mode: 'date' }),
    completedBy: uuid('completed_by').references(() => users.id, { onDelete: 'set null' }),
    cancellationReason: text('cancellation_reason'),

    ...timestamps,
  },
  (table) => [
    index('logistics_quote_requests_request_number_idx').on(table.requestNumber),
    index('logistics_quote_requests_status_idx').on(table.status),
    index('logistics_quote_requests_requested_by_idx').on(table.requestedBy),
    index('logistics_quote_requests_assigned_to_idx').on(table.assignedTo),
    index('logistics_quote_requests_priority_idx').on(table.priority),
  ],
).enableRLS();

export type LogisticsQuoteRequest = typeof logisticsQuoteRequests.$inferSelect;

/**
 * Attachments for quote requests - supporting PDFs and documents
 */
export const logisticsQuoteRequestAttachments = pgTable(
  'logistics_quote_request_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .references(() => logisticsQuoteRequests.id, { onDelete: 'cascade' })
      .notNull(),

    // File details
    fileName: text('file_name').notNull(),
    fileUrl: text('file_url').notNull(),
    fileSize: integer('file_size'),
    mimeType: text('mime_type'),

    // Metadata
    description: text('description'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    uploadedAt: timestamp('uploaded_at', { mode: 'date' }).notNull().defaultNow(),

    ...timestamps,
  },
  (table) => [index('logistics_quote_request_attachments_request_id_idx').on(table.requestId)],
).enableRLS();

export type LogisticsQuoteRequestAttachment = typeof logisticsQuoteRequestAttachments.$inferSelect;

/**
 * The forwarders a quote request went to, and where each one stands
 *
 * A row is added when a forwarder is chosen for the request; copying its
 * email stamps `sentAt`, saving its quote moves it to `quoted`, and accepting
 * another forwarder's quote moves it to `declined`.
 */
export const logisticsQuoteRequestRecipients = pgTable(
  'logistics_quote_request_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .references(() => logisticsQuoteRequests.id, { onDelete: 'cascade' })
      .notNull(),
    forwarderId: uuid('forwarder_id')
      .references(() => logisticsForwarders.id, { onDelete: 'cascade' })
      .notNull(),
    sentAt: timestamp('sent_at', { mode: 'date' }),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    chasedAt: timestamp('chased_at', { mode: 'date' }),
    outcome: text('outcome').notNull().default('awaiting'), // 'awaiting' | 'quoted' | 'declined'
    ...timestamps,
  },
  (table) => [
    uniqueIndex('logistics_quote_request_recipients_unique_idx').on(
      table.requestId,
      table.forwarderId,
    ),
  ],
);

export type LogisticsQuoteRequestRecipient = typeof logisticsQuoteRequestRecipients.$inferSelect;

/**
 * The forwarder's own quote document (PDF or image), kept with the quote it was read into
 */
export const logisticsQuoteAttachments = pgTable(
  'logistics_quote_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    quoteId: uuid('quote_id')
      .references(() => logisticsQuotes.id, { onDelete: 'cascade' })
      .notNull(),
    fileName: text('file_name').notNull(),
    fileUrl: text('file_url').notNull(),
    fileSize: integer('file_size'),
    mimeType: text('mime_type'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('logistics_quote_attachments_quote_id_idx').on(table.quoteId)],
);

export type LogisticsQuoteAttachment = typeof logisticsQuoteAttachments.$inferSelect;

/**
 * Every freight email the Index sent from logistics@, kept with its request
 *
 * One row per forwarder emailed: what was sent, to whom, by whom, and whether
 * the mail service accepted it. The request page reads it to show what went.
 */
export const logisticsQuoteEmails = pgTable(
  'logistics_quote_emails',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .references(() => logisticsQuoteRequests.id, { onDelete: 'cascade' })
      .notNull(),
    forwarderId: uuid('forwarder_id').references(() => logisticsForwarders.id, { onDelete: 'set null' }),
    quoteId: uuid('quote_id').references(() => logisticsQuotes.id, { onDelete: 'set null' }),
    kind: text('kind').notNull(), // 'request' | 'chase' | 'award' | 'decline'
    toEmails: text('to_emails').array().notNull(),
    ccEmails: text('cc_emails').array().notNull().default(sql`'{}'::text[]`),
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull(), // 'sent' | 'failed'
    error: text('error'),
    sentBy: uuid('sent_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('logistics_quote_emails_request_id_idx').on(table.requestId)],
);

export type LogisticsQuoteEmail = typeof logisticsQuoteEmails.$inferSelect;

// ============================================================================
// WINE EXCHANGE TABLES
// B2B marketplace connecting EU suppliers with UAE trade buyers
// ============================================================================

/**
 * Status for supplier products (consigned inventory)
 */
export const supplierProductStatus = pgEnum('supplier_product_status', [
  'incoming', // Shipment in transit to RAK
  'available', // Checked in and available for sale
  'low_stock', // Below threshold
  'sold_out', // No cases remaining
]);

/**
 * Status for exchange orders
 */
export const exchangeOrderStatus = pgEnum('exchange_order_status', [
  'pending', // Order placed, awaiting confirmation
  'confirmed', // Stock reserved
  'paid', // Payment received
  'picking', // Being picked at warehouse
  'shipped', // Out for delivery
  'delivered', // Completed
  'cancelled', // Cancelled
]);

/**
 * Status for supplier payouts
 */
export const supplierPayoutStatus = pgEnum('supplier_payout_status', [
  'pending', // Awaiting processing
  'processing', // Being processed
  'paid', // Completed
]);

/**
 * Status for supplier shipments (inbound to RAK)
 */
export const supplierShipmentStatus = pgEnum('supplier_shipment_status', [
  'draft', // Being prepared
  'submitted', // Manifest sent
  'in_transit', // Shipped
  'arrived', // At port/warehouse
  'checked_in', // Verified and added to inventory
  'issues', // Problems identified
]);

/**
 * Supplier products - consigned inventory from suppliers (partners with type='supplier')
 * Links suppliers to products with pricing and availability
 */
export const supplierProducts = pgTable(
  'supplier_products',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Supplier (partner with type='supplier')
    supplierId: uuid('supplier_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),

    // Product reference
    productId: uuid('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),

    // Supplier's own SKU/reference
    supplierSku: text('supplier_sku'),

    // Pricing (supplier's cost in EUR)
    costPriceEur: doublePrecision('cost_price_eur').notNull(),

    // Inventory tracking
    casesConsigned: integer('cases_consigned').notNull().default(0),
    casesAvailable: integer('cases_available').notNull().default(0),
    casesSold: integer('cases_sold').notNull().default(0),
    casesReserved: integer('cases_reserved').notNull().default(0),

    // Status
    status: supplierProductStatus('status').notNull().default('incoming'),

    // Low stock threshold
    lowStockThreshold: integer('low_stock_threshold').default(3),

    // Notes
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('supplier_products_supplier_id_idx').on(table.supplierId),
    index('supplier_products_product_id_idx').on(table.productId),
    index('supplier_products_status_idx').on(table.status),
  ],
).enableRLS();

export type SupplierProduct = typeof supplierProducts.$inferSelect;

/**
 * Exchange orders - orders placed by trade buyers on the exchange
 */
export const exchangeOrders = pgTable(
  'exchange_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Order reference (EXC-YYYY-XXXX)
    orderNumber: text('order_number').notNull().unique(),

    // Buyer (partner - can be retailer, distributor, etc.)
    buyerId: uuid('buyer_id')
      .references(() => partners.id, { onDelete: 'restrict' })
      .notNull(),

    // User who placed the order
    placedBy: uuid('placed_by')
      .references(() => users.id, { onDelete: 'set null' })
      .notNull(),

    // Status
    status: exchangeOrderStatus('status').notNull().default('pending'),

    // Financials (USD)
    subtotalUsd: doublePrecision('subtotal_usd').notNull().default(0),
    deliveryFeeUsd: doublePrecision('delivery_fee_usd').notNull().default(0),
    totalUsd: doublePrecision('total_usd').notNull().default(0),

    // Delivery details
    deliveryAddress: text('delivery_address'),
    deliveryNotes: text('delivery_notes'),

    // Order notes
    buyerNotes: text('buyer_notes'),
    internalNotes: text('internal_notes'),

    // Timestamps
    placedAt: timestamp('placed_at', { mode: 'date' }).notNull().defaultNow(),
    confirmedAt: timestamp('confirmed_at', { mode: 'date' }),
    paidAt: timestamp('paid_at', { mode: 'date' }),
    shippedAt: timestamp('shipped_at', { mode: 'date' }),
    deliveredAt: timestamp('delivered_at', { mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { mode: 'date' }),
    cancellationReason: text('cancellation_reason'),

    ...timestamps,
  },
  (table) => [
    index('exchange_orders_order_number_idx').on(table.orderNumber),
    index('exchange_orders_buyer_id_idx').on(table.buyerId),
    index('exchange_orders_status_idx').on(table.status),
    index('exchange_orders_placed_at_idx').on(table.placedAt),
  ],
).enableRLS();

export type ExchangeOrder = typeof exchangeOrders.$inferSelect;

/**
 * Exchange order items - line items in exchange orders
 * Tracks which supplier product was purchased
 */
export const exchangeOrderItems = pgTable(
  'exchange_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Order reference
    orderId: uuid('order_id')
      .references(() => exchangeOrders.id, { onDelete: 'cascade' })
      .notNull(),

    // Supplier product reference
    supplierProductId: uuid('supplier_product_id')
      .references(() => supplierProducts.id, { onDelete: 'restrict' })
      .notNull(),

    // Supplier reference (denormalized for reporting)
    supplierId: uuid('supplier_id')
      .references(() => partners.id, { onDelete: 'restrict' })
      .notNull(),

    // Quantity
    quantity: integer('quantity').notNull(),

    // Pricing at time of order (USD)
    unitPriceUsd: doublePrecision('unit_price_usd').notNull(),
    lineTotalUsd: doublePrecision('line_total_usd').notNull(),

    // Supplier's cost at time of order (EUR for settlement)
    supplierCostEur: doublePrecision('supplier_cost_eur').notNull(),

    // Product details (denormalized for order history)
    productName: text('product_name').notNull(),
    productVintage: text('product_vintage'),
    productRegion: text('product_region'),
    caseSize: integer('case_size').notNull(),
    bottleSize: integer('bottle_size').notNull(),

    ...timestamps,
  },
  (table) => [
    index('exchange_order_items_order_id_idx').on(table.orderId),
    index('exchange_order_items_supplier_product_id_idx').on(table.supplierProductId),
    index('exchange_order_items_supplier_id_idx').on(table.supplierId),
  ],
).enableRLS();

export type ExchangeOrderItem = typeof exchangeOrderItems.$inferSelect;

/**
 * Supplier payouts - monthly settlement records for suppliers
 */
export const supplierPayouts = pgTable(
  'supplier_payouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Payout reference (PAY-YYYY-MM-XXXX)
    payoutNumber: text('payout_number').notNull().unique(),

    // Supplier
    supplierId: uuid('supplier_id')
      .references(() => partners.id, { onDelete: 'restrict' })
      .notNull(),

    // Period
    periodStart: timestamp('period_start', { mode: 'date' }).notNull(),
    periodEnd: timestamp('period_end', { mode: 'date' }).notNull(),

    // Financials (EUR)
    grossSalesEur: doublePrecision('gross_sales_eur').notNull().default(0),
    commissionEur: doublePrecision('commission_eur').notNull().default(0),
    commissionRate: doublePrecision('commission_rate').notNull(), // Rate at time of payout
    netPayoutEur: doublePrecision('net_payout_eur').notNull().default(0),

    // Order count for this period
    orderCount: integer('order_count').notNull().default(0),
    itemCount: integer('item_count').notNull().default(0),

    // Status
    status: supplierPayoutStatus('status').notNull().default('pending'),

    // Payment details
    paidAt: timestamp('paid_at', { mode: 'date' }),
    paymentReference: text('payment_reference'),
    processedBy: uuid('processed_by').references(() => users.id, { onDelete: 'set null' }),

    // Notes
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('supplier_payouts_payout_number_idx').on(table.payoutNumber),
    index('supplier_payouts_supplier_id_idx').on(table.supplierId),
    index('supplier_payouts_status_idx').on(table.status),
    index('supplier_payouts_period_idx').on(table.periodStart, table.periodEnd),
  ],
).enableRLS();

export type SupplierPayout = typeof supplierPayouts.$inferSelect;

/**
 * Supplier shipments - inbound shipments from suppliers to RAK warehouse
 */
export const supplierShipments = pgTable(
  'supplier_shipments',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Shipment reference (SHP-YYYY-XXXX)
    shipmentNumber: text('shipment_number').notNull().unique(),

    // Supplier
    supplierId: uuid('supplier_id')
      .references(() => partners.id, { onDelete: 'restrict' })
      .notNull(),

    // Status
    status: supplierShipmentStatus('status').notNull().default('draft'),

    // Tracking
    trackingNumber: text('tracking_number'),
    carrier: text('carrier'),

    // Dates
    expectedArrival: timestamp('expected_arrival', { mode: 'date' }),
    actualArrival: timestamp('actual_arrival', { mode: 'date' }),
    checkedInAt: timestamp('checked_in_at', { mode: 'date' }),
    checkedInBy: uuid('checked_in_by').references(() => users.id, { onDelete: 'set null' }),

    // Totals
    totalCases: integer('total_cases').notNull().default(0),
    totalProducts: integer('total_products').notNull().default(0),

    // Notes
    notes: text('notes'),
    issueNotes: text('issue_notes'),

    ...timestamps,
  },
  (table) => [
    index('supplier_shipments_shipment_number_idx').on(table.shipmentNumber),
    index('supplier_shipments_supplier_id_idx').on(table.supplierId),
    index('supplier_shipments_status_idx').on(table.status),
  ],
).enableRLS();

export type SupplierShipment = typeof supplierShipments.$inferSelect;

/**
 * Supplier shipment items - products in an inbound shipment
 */
export const supplierShipmentItems = pgTable(
  'supplier_shipment_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),

    // Shipment reference
    shipmentId: uuid('shipment_id')
      .references(() => supplierShipments.id, { onDelete: 'cascade' })
      .notNull(),

    // Product reference (optional - may be created during check-in)
    productId: uuid('product_id').references(() => products.id, { onDelete: 'set null' }),

    // Supplier product (created/updated on check-in)
    supplierProductId: uuid('supplier_product_id').references(() => supplierProducts.id, {
      onDelete: 'set null',
    }),

    // Product details from manifest
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: text('vintage'),
    region: text('region'),
    country: text('country'),
    caseSize: integer('case_size').notNull().default(12),
    bottleSize: integer('bottle_size').notNull().default(750),

    // Quantity
    casesExpected: integer('cases_expected').notNull(),
    casesReceived: integer('cases_received'),

    // Pricing (EUR)
    costPriceEur: doublePrecision('cost_price_eur').notNull(),

    // LWIN matching
    lwin7: text('lwin7'),
    lwin11: text('lwin11'),
    matchConfidence: doublePrecision('match_confidence'),

    // Notes
    notes: text('notes'),

    ...timestamps,
  },
  (table) => [
    index('supplier_shipment_items_shipment_id_idx').on(table.shipmentId),
    index('supplier_shipment_items_product_id_idx').on(table.productId),
  ],
).enableRLS();

export type SupplierShipmentItem = typeof supplierShipmentItems.$inferSelect;

// ============================================================================
// WMS (Warehouse Management System)
// ============================================================================

export const wmsLocationType = pgEnum('wms_location_type', [
  'rack',
  'floor',
  'receiving',
  'shipping',
  /**
   * Somebody else's premises.
   *
   * A distributor holding a member's wine on consignment. The wine is out of
   * bond and out of the building, but it is still owned and still unsold, so
   * it has to land somewhere rather than being decremented to nothing — which
   * is what dispatch does today, and why stock at City Drinks exists only in a
   * monthly spreadsheet.
   *
   * Every screen that assumes a location is one of our bays must exclude these:
   * they cannot be putaway targets, counted, picked from, or offered on our own
   * price lists, because the distributor is selling them.
   */
  'consignment',
]);

export const wmsStorageMethod = pgEnum('wms_storage_method', [
  'pallet', // Full pallet locations - pick entire pallets
  'shelf', // Shelf locations - pick individual cases
  'mixed', // Can store either
]);

export const wmsMovementType = pgEnum('wms_movement_type', [
  'receive',
  'putaway',
  'transfer',
  'pick',
  'adjust',
  'count',
  'ownership_transfer',
  'repack_out',
  'repack_in',
  'pallet_add',
  'pallet_remove',
  'pallet_move',
  'pallet_unseal',
  'pallet_dissolve',
  'pallet_dispatch',
  'dispatch',
]);

export const wmsReservationStatus = pgEnum('wms_reservation_status', [
  'active',
  'picked',
  'released',
]);

export const wmsCycleCountStatus = pgEnum('wms_cycle_count_status', [
  'pending',
  'in_progress',
  'completed',
  'reconciled',
]);

export const wmsPickListStatus = pgEnum('wms_pick_list_status', [
  'pending',
  'in_progress',
  'completed',
  'cancelled',
]);

export const wmsDispatchBatchStatus = pgEnum('wms_dispatch_batch_status', [
  'draft',
  'picking',
  'staged',
  'dispatched',
  'delivered',
]);

export const wmsPalletStatus = pgEnum('wms_pallet_status', [
  'active',
  'sealed',
  'retrieved',
  'archived',
]);

export const wmsRequestType = pgEnum('wms_request_type', [
  'transfer',
  'mark_for_sale',
  'withdrawal',
  /**
   * A chargeable inspection: each bottle examined and photographed, with a
   * written report. Ordered by the owner from their own cellar screen.
   */
  'condition_report',
]);

export const wmsRequestStatus = pgEnum('wms_request_status', [
  'pending',
  'approved',
  'rejected',
  'completed',
]);

export const settlementStatus = pgEnum('settlement_status', [
  'pending',
  'payment_received',
  'settled',
]);

/**
 * WMS Locations - warehouse bin locations
 */
export const wmsLocations = pgTable(
  'wms_locations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    locationCode: text('location_code').notNull().unique(),
    aisle: text('aisle').notNull(),
    bay: text('bay').notNull(),
    level: text('level').notNull(),
    locationType: wmsLocationType('location_type').notNull(),
    /**
     * Whose premises this is. Null for our own bays.
     *
     * Set on a `consignment` location so a placement knows who is holding the
     * wine, and so the owner's cellar can say "with City Drinks" rather than
     * naming a bay that is not ours.
     */
    partnerId: uuid('partner_id').references(() => partners.id),
    storageMethod: wmsStorageMethod('storage_method').default('shelf'),
    position: text('position'), // Optional sub-position (e.g., 'L', 'R', '01', '02')
    capacityCases: integer('capacity_cases'),
    requiresForklift: boolean('requires_forklift').default(false),
    isActive: boolean('is_active').default(true),
    barcode: text('barcode').notNull().unique(),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('wms_locations_aisle_idx').on(table.aisle),
    index('wms_locations_location_type_idx').on(table.locationType),
    index('wms_locations_barcode_idx').on(table.barcode),
  ],
);

export type WmsLocation = typeof wmsLocations.$inferSelect;

/**
 * WMS Stock - stock by location with multi-owner support
 */
export const wmsStock = pgTable(
  'wms_stock',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    locationId: uuid('location_id')
      .references(() => wmsLocations.id)
      .notNull(),
    ownerId: uuid('owner_id')
      .references(() => partners.id)
      .notNull(),
    ownerName: text('owner_name').notNull(),
    lwin18: text('lwin18').notNull(),
    supplierSku: text('supplier_sku'), // Supplier's own reference code (e.g., W-codes from CRURATED)
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: integer('vintage'),
    bottleSize: text('bottle_size').default('750ml'),
    caseConfig: integer('case_config').default(12),
    quantityCases: integer('quantity_cases').notNull().default(0),
    reservedCases: integer('reserved_cases').notNull().default(0),
    availableCases: integer('available_cases').notNull().default(0),
    // Loose bottles from opened (split) cases at this location, authoritative
    // count. quantityCases counts SEALED cases; openBottles holds bottles from
    // cracked cases. Total bottles = quantityCases * caseConfig + openBottles.
    // 0 for whole-case stock, so existing case flow is unaffected.
    openBottles: integer('open_bottles').notNull().default(0),
    lotNumber: text('lot_number'),
    receivedAt: timestamp('received_at', { mode: 'date' }),
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id),
    reExportBoeNumber: text('re_export_boe_number'), // Re-Export BOE for customs clearance tracking
    salesArrangement: text('sales_arrangement').default('consignment'),
    /**
     * Held for its owner, not offered for sale.
     *
     * Distinct from salesArrangement, which says how a sale is settled —
     * consignment and purchased are both for sale. This says there is no sale
     * to settle. Carried down from the shipment at receiving and honoured by
     * every surface that offers stock: the catalogue, the price lists, quote
     * lines, and reservation, so it cannot be sold by accident either.
     */
    notForSale: boolean('not_for_sale').notNull().default(false),
    /**
     * Reserved for orders: still never listed (notForSale stays true), but
     * the order paths may hold and pick it. See logisticsShipmentItems.
     */
    pickOnly: boolean('pick_only').notNull().default(false),
    consignmentCommissionPercent: doublePrecision('consignment_commission_percent'),
    expiryDate: timestamp('expiry_date', { mode: 'date' }),
    isPerishable: boolean('is_perishable').default(false),
    category: text('category'),
    notes: text('notes'),
    photos: jsonb('photos').$type<string[]>(),
    ...timestamps,
  },
  (table) => [
    index('wms_stock_location_id_idx').on(table.locationId),
    index('wms_stock_owner_id_idx').on(table.ownerId),
    index('wms_stock_lwin18_idx').on(table.lwin18),
    index('wms_stock_shipment_id_idx').on(table.shipmentId),
    index('wms_stock_lwin18_location_owner_idx').on(
      table.lwin18,
      table.locationId,
      table.ownerId,
    ),
    // Prevent duplicate stock records for same product at same location from same shipment
    /*
      Widened with the owner. The invariant every writer already maintains is
      one row per wine, per location, per OWNER — receiving looks stock up that
      way — but the index was narrower than the rule it was written to protect,
      so two partners could not hold the same wine from one shipment in one
      bay. A partial ownership transfer therefore raised a unique violation
      rather than splitting the parcel.
    */
    uniqueIndex('wms_stock_lwin18_location_shipment_unique').on(
      table.lwin18,
      table.locationId,
      table.shipmentId,
      table.ownerId,
    ),
  ],
);

export type WmsStock = typeof wmsStock.$inferSelect;

/**
 * WMS Stock Movements - audit trail for all stock movements
 */
export const wmsStockMovements = pgTable(
  'wms_stock_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    movementNumber: text('movement_number').notNull().unique(),
    movementType: wmsMovementType('movement_type').notNull(),
    lwin18: text('lwin18').notNull(),
    supplierSku: text('supplier_sku'), // Supplier's own reference code
    productName: text('product_name').notNull(),
    quantityCases: integer('quantity_cases').notNull(),
    // Bottles actually moved. A split-case pick moves bottles without moving a
    // whole case, so cases alone records it as "0" — true but useless in a
    // ledger. Null on rows written before this column existed.
    quantityBottles: integer('quantity_bottles'),
    fromLocationId: uuid('from_location_id').references(() => wmsLocations.id),
    toLocationId: uuid('to_location_id').references(() => wmsLocations.id),
    fromOwnerId: uuid('from_owner_id').references(() => partners.id),
    toOwnerId: uuid('to_owner_id').references(() => partners.id),
    /**
     * The stock row a pick or dispatch drew from (Index 3.0). No foreign key:
     * an emptied row can be deleted, and the record of what left must outlive
     * it. With from_owner_id this is what says whose bottles went out.
     */
    stockId: uuid('stock_id'),
    /**
     * The owner was worked out afterwards from the bay the movement left (only
     * one owner ever held that wine there), not recorded at the time
     */
    ownerInferred: boolean('owner_inferred').notNull().default(false),
    lotNumber: text('lot_number'),
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id),
    orderId: uuid('order_id'),
    scannedBarcodes: jsonb('scanned_barcodes').$type<string[]>(),
    notes: text('notes'),
    reasonCode: text('reason_code'),
    /**
     * Set by a write the client may retry (receiving a line). A retry finds
     * its own earlier movement by this key and changes nothing.
     */
    idempotencyKey: text('idempotency_key'),
    performedBy: uuid('performed_by')
      .references(() => users.id)
      .notNull(),
    performedAt: timestamp('performed_at', { mode: 'date' }).notNull().defaultNow(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('wms_stock_movements_idempotency_key_unique').on(table.idempotencyKey),
    index('wms_stock_movements_movement_type_idx').on(table.movementType),
    index('wms_stock_movements_lwin18_idx').on(table.lwin18),
    index('wms_stock_movements_performed_at_idx').on(table.performedAt),
    index('wms_stock_movements_from_location_id_idx').on(table.fromLocationId),
    index('wms_stock_movements_to_location_id_idx').on(table.toLocationId),
  ],
);

export type WmsStockMovement = typeof wmsStockMovements.$inferSelect;

/**
 * WMS Stock Reservations - track stock reserved for confirmed orders
 */
export const wmsStockReservations = pgTable(
  'wms_stock_reservations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    stockId: uuid('stock_id')
      .references(() => wmsStock.id)
      .notNull(),
    /*
      Whose wine this reservation is against, denormalised at creation.

      A reservation binds to a stock row, and a stock row can change owner. With
      one wine held for five partners, an order filled from whichever row the
      matcher happened to hit would settle to an arbitrary owner — so the pick
      asserts this against the row's current owner before releasing anything.
    */
    ownerId: uuid('owner_id').references(() => partners.id),
    orderType: text('order_type').notNull(), // 'zoho' | 'pco'
    orderId: uuid('order_id').notNull(),
    orderItemId: uuid('order_item_id').notNull(),
    orderNumber: text('order_number').notNull(),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    quantityCases: integer('quantity_cases').notNull(),
    /*
      Bottles the hold is for, on a by-the-bottle line. Several orders can
      share one held case (see planSharedHold); a sharer holds 0 cases. Null
      means the cases in full, as on every hold before 12 Nov 2026.
    */
    quantityBottles: integer('quantity_bottles'),
    status: wmsReservationStatus('status').notNull().default('active'),
    releasedAt: timestamp('released_at', { mode: 'date' }),
    releaseReason: text('release_reason'),
    pickedAt: timestamp('picked_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('wms_stock_reservations_stock_id_idx').on(table.stockId),
    index('wms_stock_reservations_order_id_idx').on(table.orderId),
    index('wms_stock_reservations_order_item_id_idx').on(table.orderItemId),
    index('wms_stock_reservations_status_idx').on(table.status),
    index('wms_stock_reservations_order_type_idx').on(table.orderType),
    index('wms_stock_reservations_owner_id_idx').on(table.ownerId),
  ],
);

export type WmsStockReservation = typeof wmsStockReservations.$inferSelect;

/**
 * A draft Zoho sales order whose wine is being held while the client finishes it
 *
 * Drafts are never synced into zoho_sales_orders (picking, dispatch and the
 * reports all read that table as real orders), so a draft that should hold
 * stock is recorded here instead. Its holds sit in wms_stock_reservations with
 * orderType 'zoho_draft' and orderId = this row, so they come off "available"
 * and show who holds them like any other. When the order is confirmed in
 * Zoho and syncs in, its holds are handed to the synced order, line by line.
 */
export const zohoDraftHolds = pgTable(
  'zoho_draft_holds',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    zohoSalesOrderId: text('zoho_salesorder_id').notNull().unique(),
    salesOrderNumber: text('salesorder_number').notNull(),
    customerName: text('customer_name').notNull(),
    /** active → confirmed (handed to the synced order) or released */
    status: text('status').notNull().default('active'),
    statusReason: text('status_reason'),
    lastRefreshedAt: timestamp('last_refreshed_at', { mode: 'date' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('zoho_draft_holds_status_idx').on(table.status)],
);

/** One line of a held draft, as it stood when last read from Zoho */
export const zohoDraftHoldLines = pgTable(
  'zoho_draft_hold_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    holdId: uuid('hold_id')
      .references(() => zohoDraftHolds.id, { onDelete: 'cascade' })
      .notNull(),
    zohoLineItemId: text('zoho_line_item_id').notNull(),
    sku: text('sku'),
    name: text('name').notNull(),
    description: text('description'),
    quantity: doublePrecision('quantity').notNull(),
    unit: text('unit'),
    ...timestamps,
  },
  (table) => [index('zoho_draft_hold_lines_hold_idx').on(table.holdId)],
);

/**
 * WMS Case Labels - individual case barcode tracking
 */
export const wmsCaseLabels = pgTable(
  'wms_case_labels',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    barcode: text('barcode').notNull().unique(),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    lotNumber: text('lot_number'),
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id),
    currentLocationId: uuid('current_location_id').references(() => wmsLocations.id),
    isActive: boolean('is_active').default(true),
    // Bottles remaining in this specific physical case. NULL = sealed/full
    // (all bottles present). A number = the case has been opened (split) and
    // holds that many loose bottles. Tracked per case so two cases of the same
    // SKU can differ (one sealed, one open) — the unique case barcode disambiguates.
    openBottles: integer('open_bottles'),
    printedAt: timestamp('printed_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('wms_case_labels_barcode_idx').on(table.barcode),
    index('wms_case_labels_lwin18_idx').on(table.lwin18),
    index('wms_case_labels_current_location_id_idx').on(table.currentLocationId),
  ],
);

export type WmsCaseLabel = typeof wmsCaseLabels.$inferSelect;

/**
 * WMS Cycle Counts - inventory counting
 */
export const wmsCycleCounts = pgTable(
  'wms_cycle_counts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    countNumber: text('count_number').notNull().unique(),
    locationId: uuid('location_id').references(() => wmsLocations.id),
    status: wmsCycleCountStatus('status').default('pending'),
    expectedItems: integer('expected_items').default(0),
    countedItems: integer('counted_items').default(0),
    discrepancyCount: integer('discrepancy_count').default(0),
    createdBy: uuid('created_by').references(() => users.id),
    completedAt: timestamp('completed_at', { mode: 'date' }),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('wms_cycle_counts_location_id_idx').on(table.locationId),
    index('wms_cycle_counts_status_idx').on(table.status),
  ],
);

export type WmsCycleCount = typeof wmsCycleCounts.$inferSelect;

/**
 * WMS Cycle Count Items - individual stock items tracked during a cycle count
 */
export const wmsCycleCountItems = pgTable(
  'wms_cycle_count_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    cycleCountId: uuid('cycle_count_id')
      .notNull()
      .references(() => wmsCycleCounts.id),
    stockId: uuid('stock_id').references(() => wmsStock.id),
    locationId: uuid('location_id')
      .notNull()
      .references(() => wmsLocations.id),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    expectedQuantity: integer('expected_quantity').notNull().default(0),
    countedQuantity: integer('counted_quantity'),
    discrepancy: integer('discrepancy'),
    notes: text('notes'),
    countedAt: timestamp('counted_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('wms_cycle_count_items_count_id_idx').on(table.cycleCountId),
  ],
);

export type WmsCycleCountItem = typeof wmsCycleCountItems.$inferSelect;

/**
 * WMS Repacks - case splitting/repacking tracking
 */
export const wmsRepacks = pgTable(
  'wms_repacks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    repackNumber: text('repack_number').notNull().unique(),
    sourceLwin18: text('source_lwin18').notNull(),
    sourceProductName: text('source_product_name').notNull(),
    sourceCaseConfig: integer('source_case_config').notNull(),
    sourceQuantityCases: integer('source_quantity_cases').notNull(),
    sourceStockId: uuid('source_stock_id').references(() => wmsStock.id),
    targetLwin18: text('target_lwin18').notNull(),
    targetProductName: text('target_product_name').notNull(),
    targetCaseConfig: integer('target_case_config').notNull(),
    targetQuantityCases: integer('target_quantity_cases').notNull(),
    targetStockId: uuid('target_stock_id').references(() => wmsStock.id),
    target2Lwin18: text('target2_lwin18'),
    target2ProductName: text('target2_product_name'),
    target2CaseConfig: integer('target2_case_config'),
    target2QuantityCases: integer('target2_quantity_cases'),
    target2StockId: uuid('target2_stock_id').references(() => wmsStock.id),
    locationId: uuid('location_id')
      .references(() => wmsLocations.id)
      .notNull(),
    ownerId: uuid('owner_id')
      .references(() => partners.id)
      .notNull(),
    performedBy: uuid('performed_by')
      .references(() => users.id)
      .notNull(),
    performedAt: timestamp('performed_at', { mode: 'date' }).notNull().defaultNow(),
    notes: text('notes'),
    // Set when the repack is undone (bottles put back), so it can't be reversed
    // twice and the UI can show its state.
    reversedAt: timestamp('reversed_at', { mode: 'date' }),
    reversedBy: uuid('reversed_by').references(() => users.id),
    /**
     * Photos of the repacked case, taken at the optional last step of the
     * repack screen. Null or empty when none was taken.
     */
    photos: jsonb('photos').$type<string[]>(),
    ...timestamps,
  },
  (table) => [
    index('wms_repacks_location_id_idx').on(table.locationId),
    index('wms_repacks_owner_id_idx').on(table.ownerId),
  ],
);

export type WmsRepack = typeof wmsRepacks.$inferSelect;

/**
 * WMS Pick Lists - order picking
 */
export const wmsPickLists = pgTable(
  'wms_pick_lists',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pickListNumber: text('pick_list_number').notNull().unique(),
    status: wmsPickListStatus('status').default('pending'),
    orderId: uuid('order_id').notNull(),
    orderNumber: text('order_number').notNull(),
    totalItems: integer('total_items').notNull().default(0),
    pickedItems: integer('picked_items').notNull().default(0),
    assignedTo: uuid('assigned_to').references(() => users.id),
    startedAt: timestamp('started_at', { mode: 'date' }),
    completedAt: timestamp('completed_at', { mode: 'date' }),
    completedBy: uuid('completed_by').references(() => users.id),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('wms_pick_lists_status_idx').on(table.status),
    index('wms_pick_lists_order_id_idx').on(table.orderId),
  ],
);

export type WmsPickList = typeof wmsPickLists.$inferSelect;

/**
 * WMS Pick List Items - individual items to pick
 */
export const wmsPickListItems = pgTable(
  'wms_pick_list_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    pickListId: uuid('pick_list_id')
      .references(() => wmsPickLists.id)
      .notNull(),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    quantityCases: integer('quantity_cases').notNull(),
    // Bottle-level pick quantity. NULL = whole-case pick (use quantityCases, as
    // today). A number = pick exactly this many loose bottles; quantityCases
    // then holds how many cases must be touched/cracked (ceil(bottles / pack)).
    quantityBottles: integer('quantity_bottles'),
    suggestedLocationId: uuid('suggested_location_id').references(() => wmsLocations.id),
    suggestedStockId: uuid('suggested_stock_id').references(() => wmsStock.id),
    pickedFromLocationId: uuid('picked_from_location_id').references(() => wmsLocations.id),
    /** The stock row actually picked from, so the owner is known (Index 3.0) */
    pickedStockId: uuid('picked_stock_id'),
    pickedQuantity: integer('picked_quantity'),
    pickedAt: timestamp('picked_at', { mode: 'date' }),
    pickedBy: uuid('picked_by').references(() => users.id),
    isPicked: boolean('is_picked').default(false),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('wms_pick_list_items_pick_list_id_idx').on(table.pickListId),
    index('wms_pick_list_items_suggested_stock_id_idx').on(table.suggestedStockId),
    index('wms_pick_list_items_suggested_location_id_idx').on(table.suggestedLocationId),
  ],
);

export type WmsPickListItem = typeof wmsPickListItems.$inferSelect;

/**
 * WMS Dispatch Batches - pallet batching for distributors
 */
export const wmsDispatchBatches = pgTable(
  'wms_dispatch_batches',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    batchNumber: text('batch_number').notNull().unique(),
    status: wmsDispatchBatchStatus('status').default('draft'),
    distributorId: uuid('distributor_id')
      .references(() => partners.id)
      .notNull(),
    distributorName: text('distributor_name').notNull(),
    orderCount: integer('order_count').notNull().default(0),
    totalCases: integer('total_cases').notNull().default(0),
    palletCount: integer('pallet_count').default(1),
    estimatedWeightKg: doublePrecision('estimated_weight_kg'),
    deliveryNotes: text('delivery_notes'),
    pickListId: uuid('pick_list_id').references(() => wmsPickLists.id),
    dispatchedAt: timestamp('dispatched_at', { mode: 'date' }),
    dispatchedBy: uuid('dispatched_by').references(() => users.id),
    deliveredAt: timestamp('delivered_at', { mode: 'date' }),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('wms_dispatch_batches_status_idx').on(table.status),
    index('wms_dispatch_batches_distributor_id_idx').on(table.distributorId),
  ],
);

export type WmsDispatchBatch = typeof wmsDispatchBatches.$inferSelect;

/**
 * WMS Delivery Notes - delivery documentation
 */
export const wmsDeliveryNotes = pgTable(
  'wms_delivery_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    deliveryNoteNumber: text('delivery_note_number').notNull().unique(),
    batchId: uuid('batch_id')
      .references(() => wmsDispatchBatches.id)
      .notNull(),
    orderCount: integer('order_count').notNull().default(0),
    totalCases: integer('total_cases').notNull().default(0),
    generatedAt: timestamp('generated_at', { mode: 'date' }).notNull().defaultNow(),
    generatedBy: uuid('generated_by')
      .references(() => users.id)
      .notNull(),
    pdfUrl: text('pdf_url'),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [index('wms_delivery_notes_batch_id_idx').on(table.batchId)],
);

export type WmsDeliveryNote = typeof wmsDeliveryNotes.$inferSelect;

/**
 * WMS Dispatch Batch Orders - orders in a batch
 */
export const wmsDispatchBatchOrders = pgTable(
  'wms_dispatch_batch_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    batchId: uuid('batch_id')
      .references(() => wmsDispatchBatches.id)
      .notNull(),
    orderId: uuid('order_id').notNull(),
    orderNumber: text('order_number').notNull(),
    addedAt: timestamp('added_at', { mode: 'date' }).notNull().defaultNow(),
    deliveryNoteId: uuid('delivery_note_id').references(() => wmsDeliveryNotes.id),
    ...timestamps,
  },
  (table) => [
    index('wms_dispatch_batch_orders_batch_id_idx').on(table.batchId),
    index('wms_dispatch_batch_orders_order_id_idx').on(table.orderId),
  ],
);

export type WmsDispatchBatchOrder = typeof wmsDispatchBatchOrders.$inferSelect;

/**
 * WMS Pallets - customer storage pallets
 */
export const wmsPallets = pgTable(
  'wms_pallets',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    palletCode: text('pallet_code').notNull().unique(),
    barcode: text('barcode').notNull().unique(),
    ownerId: uuid('owner_id')
      .references(() => partners.id)
      .notNull(),
    ownerName: text('owner_name').notNull(),
    locationId: uuid('location_id').references(() => wmsLocations.id),
    totalCases: integer('total_cases').notNull().default(0),
    storageType: text('storage_type').default('customer_storage'),
    monthlyStorageFee: doublePrecision('monthly_storage_fee'),
    feeType: text('fee_type').default('per_case'),
    status: wmsPalletStatus('status').default('active'),
    isSealed: boolean('is_sealed').default(false),
    sealedAt: timestamp('sealed_at', { mode: 'date' }),
    sealedBy: uuid('sealed_by').references(() => users.id),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('wms_pallets_owner_id_idx').on(table.ownerId),
    index('wms_pallets_location_id_idx').on(table.locationId),
    index('wms_pallets_status_idx').on(table.status),
    index('wms_pallets_barcode_idx').on(table.barcode),
  ],
);

export type WmsPallet = typeof wmsPallets.$inferSelect;

/**
 * WMS Pallet Cases - cases linked to pallets
 */
export const wmsPalletCases = pgTable(
  'wms_pallet_cases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    palletId: uuid('pallet_id')
      .references(() => wmsPallets.id)
      .notNull(),
    caseLabelId: uuid('case_label_id')
      .references(() => wmsCaseLabels.id)
      .notNull(),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    addedAt: timestamp('added_at', { mode: 'date' }).notNull().defaultNow(),
    addedBy: uuid('added_by')
      .references(() => users.id)
      .notNull(),
    removedAt: timestamp('removed_at', { mode: 'date' }),
    removedBy: uuid('removed_by').references(() => users.id),
    removalReason: text('removal_reason'),
    ...timestamps,
  },
  (table) => [
    index('wms_pallet_cases_pallet_id_idx').on(table.palletId),
    index('wms_pallet_cases_case_label_id_idx').on(table.caseLabelId),
  ],
);

export type WmsPalletCase = typeof wmsPalletCases.$inferSelect;

/**
 * WMS Storage Charges - storage fee tracking
 */
export const wmsStorageCharges = pgTable(
  'wms_storage_charges',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    chargeNumber: text('charge_number').notNull().unique(),
    palletId: uuid('pallet_id').references(() => wmsPallets.id),
    ownerId: uuid('owner_id')
      .references(() => partners.id)
      .notNull(),
    ownerName: text('owner_name').notNull(),
    periodStart: timestamp('period_start', { mode: 'date' }).notNull(),
    periodEnd: timestamp('period_end', { mode: 'date' }).notNull(),
    caseCount: integer('case_count').notNull(),
    palletCount: integer('pallet_count').notNull().default(1),
    ratePerUnit: doublePrecision('rate_per_unit').notNull(),
    rateType: text('rate_type').notNull(),
    totalAmount: doublePrecision('total_amount').notNull(),
    currency: text('currency').default('USD'),
    invoiced: boolean('invoiced').default(false),
    zohoInvoiceId: text('zoho_invoice_id'),
    paidAt: timestamp('paid_at', { mode: 'date' }),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('wms_storage_charges_owner_id_idx').on(table.ownerId),
    index('wms_storage_charges_pallet_id_idx').on(table.palletId),
  ],
);

export type WmsStorageCharge = typeof wmsStorageCharges.$inferSelect;

/**
 * WMS Partner Requests - partner action requests
 */
export const wmsPartnerRequests = pgTable(
  'wms_partner_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestNumber: text('request_number').notNull().unique(),
    requestType: wmsRequestType('request_type').notNull(),
    status: wmsRequestStatus('status').default('pending'),
    partnerId: uuid('partner_id')
      .references(() => partners.id)
      .notNull(),
    requestedBy: uuid('requested_by')
      .references(() => users.id)
      .notNull(),
    requestedAt: timestamp('requested_at', { mode: 'date' }).notNull().defaultNow(),
    stockId: uuid('stock_id').references(() => wmsStock.id),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    quantityCases: integer('quantity_cases').notNull(),
    targetLocationId: uuid('target_location_id').references(() => wmsLocations.id),
    partnerNotes: text('partner_notes'),
    adminNotes: text('admin_notes'),
    resolvedBy: uuid('resolved_by').references(() => users.id),
    resolvedAt: timestamp('resolved_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('wms_partner_requests_partner_id_idx').on(table.partnerId),
    index('wms_partner_requests_status_idx').on(table.status),
  ],
);

export type WmsPartnerRequest = typeof wmsPartnerRequests.$inferSelect;

/**
 * Where a release request has got to
 *
 * Deliberately the same vocabulary as `quoteStatus`, which already describes
 * this shape for buy requests — compose, submit, review, push back, confirm.
 * A team that knows one flow should not have to learn a second set of words
 * for the same sequence.
 */
export const cellarReleaseStatus = pgEnum('cellar_release_status', [
  'draft',
  'submitted',
  'under_review',
  'revision_requested',
  'confirmed',
  'cancelled',
]);

/**
 * A member asking for their own wine to be released
 *
 * Not an order and not a purchase: the wine is already theirs. What is being
 * agreed is what it costs to get it out of bond and to them, which is why it
 * carries a quote and an approval rather than a price and a basket.
 */
export const cellarReleaseRequests = pgTable(
  'cellar_release_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestNumber: text('request_number').notNull().unique(),
    partnerId: uuid('partner_id')
      .references(() => partners.id)
      .notNull(),
    requestedBy: uuid('requested_by')
      .references(() => users.id)
      .notNull(),
    status: cellarReleaseStatus('status').notNull().default('draft'),

    /** Where it is going, and anything the member wants us to know */
    deliveryAddress: text('delivery_address'),
    memberNotes: text('member_notes'),
    adminNotes: text('admin_notes'),

    /*
      The quote, and the basis it was built on.

      A rate version is stored with the figures because a quote raised in March
      must still be explicable in September — the same reason a shipment
      records the FX rate it was priced at rather than only the result.
    */
    clearanceRateVersion: text('clearance_rate_version'),
    goodsValueUsd: doublePrecision('goods_value_usd'),
    clearanceCostUsd: doublePrecision('clearance_cost_usd'),
    deliveryCostUsd: doublePrecision('delivery_cost_usd'),
    /** C&C's own margin, kept apart so it can be reported on */
    serviceFeeUsd: doublePrecision('service_fee_usd'),
    /*
      Anything the rate card does not foresee — a customs inspection, a
      storage day, a second attempt at a delivery. Carried with its reason so
      a figure that differs from the card can be explained later without
      anyone remembering.
    */
    /*
      Breaking sealed cases, kept as its own line rather than folded into the
      additional charge. A member is entitled to know why a fee exists, and a
      charge that arrives inside a generic bucket cannot carry its own
      explanation — nor be checked against the cases it is for.
    */
    repackCostUsd: doublePrecision('repack_cost_usd'),
    repackCases: integer('repack_cases'),
    additionalChargeUsd: doublePrecision('additional_charge_usd'),
    additionalChargeLabel: text('additional_charge_label'),
    totalCostUsd: doublePrecision('total_cost_usd'),
    quotedAt: timestamp('quoted_at', { mode: 'date' }),
    quotedBy: uuid('quoted_by').references(() => users.id),

    submittedAt: timestamp('submitted_at', { mode: 'date' }),
    confirmedAt: timestamp('confirmed_at', { mode: 'date' }),
    confirmedBy: uuid('confirmed_by').references(() => users.id),

    /** The order raised once the member has agreed the cost */
    privateClientOrderId: uuid('private_client_order_id'),

    ...timestamps,
  },
  (table) => [
    index('cellar_release_requests_partner_idx').on(table.partnerId),
    index('cellar_release_requests_status_idx').on(table.status),
  ],
);

export type CellarReleaseRequest = typeof cellarReleaseRequests.$inferSelect;

/**
 * One wine on a release request
 *
 * Quantities are held in bottles because a member may ask for three from a
 * six-pack, and the warehouse can do that. Cases are derived where the request
 * happens to be whole cases; bottles are the truth.
 */
export const cellarReleaseRequestItems = pgTable(
  'cellar_release_request_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    requestId: uuid('request_id')
      .references(() => cellarReleaseRequests.id, { onDelete: 'cascade' })
      .notNull(),
    stockId: uuid('stock_id').references(() => wmsStock.id),
    /** Carried so the pick names the lot, not just the wine */
    lotNumber: text('lot_number'),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    vintage: integer('vintage'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config'),
    /** What the member asked for */
    bottles: integer('bottles').notNull(),
    ...timestamps,
  },
  (table) => [
    index('cellar_release_request_items_request_idx').on(table.requestId),
  ],
);

export type CellarReleaseRequestItem =
  typeof cellarReleaseRequestItems.$inferSelect;

/**
 * The places a member has wine delivered — home, the office, a friend's villa
 *
 * The default row is mirrored onto `partners.deliveryAddress`, which the
 * profile, admin screens and older code still read. That column stays the
 * truth for the default: a read that finds the two disagreeing (an admin edited
 * the partner record) takes the partner's version.
 */
export const cellarDeliveryAddresses = pgTable(
  'cellar_delivery_addresses',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    /** What the member calls it: Home, Office, Mum's */
    label: text('label').notNull(),
    address: text('address').notNull(),
    /** Gate code, who to ask for */
    instructions: text('instructions'),
    isDefault: boolean('is_default').notNull().default(false),
    ...timestamps,
  },
  (table) => [
    index('cellar_delivery_addresses_partner_idx').on(table.partnerId),
  ],
);

export type CellarDeliveryAddress = typeof cellarDeliveryAddresses.$inferSelect;

/**
 * How a member would like one delivery made
 *
 * A separate table rather than columns on the request, so the request's many
 * existing whole-row reads cannot fail on a migration that has not run. Read
 * behind a guard; a missing table hides these details and nothing else.
 *
 * The preferred date is a wish, not a booking. The date actually arranged is
 * the order's `scheduledDeliveryDate`, set by whoever schedules the delivery.
 */
export const cellarReleaseDeliveryDetails = pgTable(
  'cellar_release_delivery_details',
  {
    requestId: uuid('request_id')
      .primaryKey()
      .references(() => cellarReleaseRequests.id, { onDelete: 'cascade' }),
    /** The saved address chosen, if one was */
    addressId: uuid('address_id').references(() => cellarDeliveryAddresses.id, {
      onDelete: 'set null',
    }),
    addressLabel: text('address_label'),
    deliveryInstructions: text('delivery_instructions'),
    /** YYYY-MM-DD */
    preferredDate: date('preferred_date', { mode: 'string' }),
    /** morning | afternoon | any */
    preferredWindow: text('preferred_window'),
    isGift: boolean('is_gift').notNull().default(false),
    recipientName: text('recipient_name'),
    recipientPhone: text('recipient_phone'),
    giftMessage: text('gift_message'),
    ...timestamps,
  },
);

export type CellarReleaseDeliveryDetails =
  typeof cellarReleaseDeliveryDetails.$inferSelect;

/* -------------------------------------------------------------------------- */
/*                          SELLING FROM THE POOL                             */
/* -------------------------------------------------------------------------- */

/**
 * How far a member's instruction to sell has got.
 *
 * Two of these carry the weight. `listed` is wine on the trade and
 * private-client lists, still in bond with us, and the member may still change
 * their mind. `placed` is wine handed to a mainland distributor for retail: it
 * is duty-paid, out of the building, and cannot be recalled.
 *
 * The step between them is C&C's to take and needs no approval from the member
 * — a distributor will not stock something merely because a client wants to
 * push it. Which means the member's own point of no return is the moment they
 * offer, not the moment we place, and the offer screen has to say so plainly.
 */
export const saleMandateStatus = pgEnum('sale_mandate_status', [
  'draft',
  'offered',
  'listed',
  'placed',
  'partially_sold',
  'sold',
  'withdrawn',
  'expired',
  'suspended',
]);

/**
 * A member's instruction to C&C to sell wine on their behalf
 *
 * Ownership does not move when wine is offered. The member keeps it through
 * the whole chain and is paid on sell-through; what a mandate changes is
 * whether the wine may be sold, and by whom.
 *
 * One mandate per wine, not per basket. A member offering three wines at once
 * creates three, because each is then listed, priced, placed and sold on its
 * own timetable — and we may well want one of them and not the others.
 *
 * The wine's identity is frozen here rather than joined, so a mandate stays
 * readable after a repack renames the stock underneath it.
 */
export const saleMandates = pgTable(
  'sale_mandates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mandateNumber: text('mandate_number').notNull().unique(),

    ownerId: uuid('owner_id')
      .references(() => partners.id)
      .notNull(),
    ownerName: text('owner_name').notNull(),

    lwin18: text('lwin18').notNull(),
    /** Pack-agnostic key, so the catalogue joins this the way pricing does */
    lwinKey: text('lwin_key').notNull(),
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: integer('vintage'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config'),

    /** Bottles, because that is the unit a cellar member thinks in */
    bottlesOffered: integer('bottles_offered').notNull(),
    bottlesRemaining: integer('bottles_remaining').notNull(),

    /*
      What the member receives, not the shelf price. They name this number and
      they get this number; C&C's commission is added on top and shown to them
      while they are setting it, rather than deducted from it afterwards.
    */
    askPerBottleUsd: doublePrecision('ask_per_bottle_usd').notNull(),
    /*
      The currency the member typed their price in. USD is the base and what
      everything is settled in; a price set in EUR, GBP or AED is converted at
      the rate on the day it was listed, and that rate is kept here so a later
      move in the exchange rate never changes what the member was promised.
    */
    askCurrency: text('ask_currency').notNull().default('USD'),
    askPerBottleLocal: doublePrecision('ask_per_bottle_local'),
    /** USD per one unit of askCurrency, on askFxAt */
    askFxRate: doublePrecision('ask_fx_rate'),
    askFxAt: timestamp('ask_fx_at', { mode: 'date' }),

    status: saleMandateStatus('status').notNull().default('draft'),
    expiresAt: timestamp('expires_at', { mode: 'date' }),

    ownerNotes: text('owner_notes'),
    adminNotes: text('admin_notes'),

    offeredAt: timestamp('offered_at', { mode: 'date' }),
    listedAt: timestamp('listed_at', { mode: 'date' }),
    listedBy: uuid('listed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    /*
      Where a parcel went, and who sent it. Placement is the hop that cannot be
      undone — duty is paid and the wine leaves the building — so the record of
      who decided it has to survive the mandate closing.
    */
    /*
      A rate agreed with this member for this parcel, overriding the standard
      2.5/5. commissionPctFor has always described this; the column it described
      did not exist, so a negotiated rate had no way to be honoured.
    */
    commissionPctOverride: doublePrecision('commission_pct_override'),
    placedAt: timestamp('placed_at', { mode: 'date' }),
    placedBy: uuid('placed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    placedWithPartnerId: uuid('placed_with_partner_id').references(
      () => partners.id,
    ),
    placedLocationId: uuid('placed_location_id'),
    withdrawnAt: timestamp('withdrawn_at', { mode: 'date' }),
    withdrawnBy: uuid('withdrawn_by').references(() => users.id, {
      onDelete: 'set null',
    }),

    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('sale_mandates_owner_idx').on(table.ownerId),
    index('sale_mandates_status_idx').on(table.status),
    /* The catalogue joins live mandates by wine, to price them from the ask. */
    index('sale_mandates_lwin_key_status_idx').on(table.lwinKey, table.status),
  ],
);

export type SaleMandate = typeof saleMandates.$inferSelect;

/**
 * The exact parcels a mandate covers
 *
 * Twelve bottles of one wine can sit in three bays as three stock rows, so a
 * mandate names them rather than trusting a later search to find the same wine
 * again. That buys three things: the lot and customs references travel with any
 * sale, a sale can pin the parcel it actually drew down, and withdrawal
 * restores the hold state each row had BEFORE it was offered instead of
 * assuming it was sellable.
 */
export const saleMandateLots = pgTable(
  'sale_mandate_lots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    mandateId: uuid('mandate_id')
      .references(() => saleMandates.id, { onDelete: 'cascade' })
      .notNull(),
    stockId: uuid('stock_id')
      .references(() => wmsStock.id)
      .notNull(),

    locationId: uuid('location_id').references(() => wmsLocations.id),
    lotNumber: text('lot_number'),
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id),
    /** The customs trail of the goods, carried so a sale can evidence it */
    reExportBoeNumber: text('re_export_boe_number'),

    bottlesOffered: integer('bottles_offered').notNull(),
    bottlesRemaining: integer('bottles_remaining').notNull(),

    /*
      What the row's hold flag was before we cleared it.

      Withdrawal has to put back what was there, not assume the wine was
      sellable to begin with — most of a private cellar is held for its owner,
      and restoring it to `false` would quietly list the lot.
    */
    previousNotForSale: boolean('previous_not_for_sale').notNull().default(true),

    ...timestamps,
  },
  (table) => [
    index('sale_mandate_lots_mandate_idx').on(table.mandateId),
    index('sale_mandate_lots_stock_idx').on(table.stockId),
  ],
);

export type SaleMandateLot = typeof saleMandateLots.$inferSelect;

/**
 * What it costs a member to take their own wine out of bond
 *
 * Distinct from `wmsOwnerPricingSettings`, which prices wine we sell: margins
 * over landed cost, in-bond and private-client. This runs the other way — the
 * member already owns the goods, and what is being priced is duty, clearance
 * and the drive.
 *
 * One row per partner, plus a row with a null partner as the house default, so
 * a new member is quotable on the day they join rather than after somebody
 * remembers to configure them.
 */
export const cellarReleaseRates = pgTable(
  'cellar_release_rates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Null is the default every partner falls back to */
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'cascade',
    }),
    /** A label the quote records, so an old figure stays explicable */
    version: text('version').notNull().default('v1'),

    /*
      Everything below that is a percentage takes the declared value of the
      goods as its base, which is how the published rate card already
      describes a mainland release: an uplift on the duty-free price.
    */
    /*
      Duty and clearance are one charge. What is paid at clearance is the duty,
      assessed on the declared value — a separate per-case clearance fee beside
      it was the same money counted twice.
    */
    dutyPct: doublePrecision('duty_pct').notNull().default(0),
    /** VAT, applied last, to the released value as a whole */
    vatPct: doublePrecision('vat_pct').notNull().default(0),
    /** The licensed partner who actually delivers on the mainland */
    distributorMarginPct: doublePrecision('distributor_margin_pct')
      .notNull()
      .default(0),
    /*
      A fixed distributor charge per bottle, on top of the percentage.

      A distributor quoting a flat fee per bottle could only be entered as a
      percentage worked back from one declared value, which was then wrong for
      every other wine (Sophie, 7 December 2026).
    */
    distributorPerBottle: doublePrecision('distributor_per_bottle')
      .notNull()
      .default(0),
    /*
      The Bottle Store's own logistics per bottle, in AED (Sophie, 7 December
      2026). Charged inside the chain after duty and before the distributor's
      margin, and on a card where it is set it replaces the delivery call-out
      and per-case charge: those stay for other distributors and home delivery.
    */
    distributorLogisticsAed: doublePrecision('distributor_logistics_aed')
      .notNull()
      .default(5),
    /** What C&C earns for handling the release */
    ccMarginPct: doublePrecision('cc_margin_pct').notNull().default(0),
    /*
      Breaking a sealed case.

      A member taking six bottles out of a twelve is not a book entry: somebody
      opens the case, counts, relabels and restacks both halves, and the
      remainder is worth less as a broken case than it was sealed. Charged per
      case opened, not per bottle taken, because the work is the same whether
      one bottle leaves or eleven.
    */
    repackPerCase: doublePrecision('repack_per_case').notNull().default(0),
    /** Moving it out of the free zone */
    transferPerBottle: doublePrecision('transfer_per_bottle')
      .notNull()
      .default(0),
    /** The drive: a flat call-out plus anything per case */
    deliveryFlat: doublePrecision('delivery_flat').notNull().default(0),
    deliveryPerCase: doublePrecision('delivery_per_case').notNull().default(0),

    /*
      Private Cellar membership. A monthly fee covers a number of cases; each
      case above that is charged per month. Held on the rate card so a member
      on bespoke terms is one override, not a code change.
    */
    membershipFeeAed: doublePrecision('membership_fee_aed')
      .notNull()
      .default(600),
    includedCases: integer('included_cases').notNull().default(20),
    /** Per 12-bottle case above the allowance; a 6-bottle case is half */
    extraCaseMonthlyAed: doublePrecision('extra_case_monthly_aed')
      .notNull()
      .default(8),

    notes: text('notes'),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cellar_release_rates_partner_idx').on(table.partnerId),
  ],
);

export type CellarReleaseRates = typeof cellarReleaseRates.$inferSelect;

/**
 * Consignment Settlements - tracking payments to stock owners
 */
export const consignmentSettlements = pgTable(
  'consignment_settlements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    settlementNumber: text('settlement_number').notNull().unique(),
    orderId: uuid('order_id').notNull(),
    orderNumber: text('order_number').notNull(),
    zohoInvoiceId: text('zoho_invoice_id'),
    zohoInvoiceNumber: text('zoho_invoice_number'),
    zohoBillId: text('zoho_bill_id'),
    ownerId: uuid('owner_id')
      .references(() => partners.id)
      .notNull(),
    ownerName: text('owner_name').notNull(),
    saleAmount: doublePrecision('sale_amount').notNull(),
    commissionPercent: doublePrecision('commission_percent').notNull(),
    commissionAmount: doublePrecision('commission_amount').notNull(),
    owedToOwner: doublePrecision('owed_to_owner').notNull(),
    currency: text('currency').default('USD'),
    status: settlementStatus('status').default('pending'),
    invoicePaidAt: timestamp('invoice_paid_at', { mode: 'date' }),
    settledAt: timestamp('settled_at', { mode: 'date' }),
    settledBy: uuid('settled_by').references(() => users.id),
    /** Which monthly run paid it, once one has */
    payoutRunId: uuid('payout_run_id'),
    /** Platform sale, distributor report, or typed in by hand */
    source: text('source').notNull().default('in_app'),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('consignment_settlements_owner_id_idx').on(table.ownerId),
    index('consignment_settlements_payout_run_idx').on(table.payoutRunId),
    index('consignment_settlements_status_idx').on(table.status),
    index('consignment_settlements_order_id_idx').on(table.orderId),
  ],
);

export type ConsignmentSettlement = typeof consignmentSettlements.$inferSelect;

/**
 * Consignment Settlement Items - line items for settlements
 */
export const consignmentSettlementItems = pgTable(
  'consignment_settlement_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    settlementId: uuid('settlement_id')
      .references(() => consignmentSettlements.id)
      .notNull(),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    quantityCases: integer('quantity_cases').notNull(),
    unitPrice: doublePrecision('unit_price').notNull(),
    lineTotal: doublePrecision('line_total').notNull(),
    stockId: uuid('stock_id').references(() => wmsStock.id),
    lotNumber: text('lot_number'),
    ...timestamps,
  },
  (table) => [index('consignment_settlement_items_settlement_id_idx').on(table.settlementId)],
);

export type ConsignmentSettlementItem = typeof consignmentSettlementItems.$inferSelect;

/**
 * Where a settlement came from
 *
 * A sale in the platform and a line on a distributor's monthly report settle
 * the same way and must be told apart, because only one of them can be
 * reconciled against an order in our own system.
 */
export const settlementSource = pgEnum('settlement_source', [
  'in_app',
  'distributor',
  'manual',
]);

/**
 * A sale of consigned wine
 *
 * The moment a member's parcel is sold, whoever sold it. Separate from the
 * settlement because these are two different facts with two different clocks:
 * the sale happens when a buyer takes the wine, and the settlement is what we
 * owe for it — which is only payable once the buyer's money is actually in.
 *
 * Commission is frozen here rather than read back from the rate constants. The
 * rate depends on who bought, the constants can change, and a settlement has to
 * stay explicable years after both.
 */
export const poolSales = pgTable(
  'pool_sales',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    saleNumber: text('sale_number').notNull().unique(),
    mandateId: uuid('mandate_id')
      .references(() => saleMandates.id)
      .notNull(),
    mandateLotId: uuid('mandate_lot_id').references(() => saleMandateLots.id),
    stockId: uuid('stock_id').references(() => wmsStock.id),
    /** The consignor — who is owed */
    ownerId: uuid('owner_id')
      .references(() => partners.id)
      .notNull(),
    ownerName: text('owner_name').notNull(),
    /** Who bought, where we know. A distributor's end customer we do not. */
    buyerPartnerId: uuid('buyer_partner_id').references(() => partners.id),
    buyerName: text('buyer_name'),
    /** Decides the commission rate, and is the reason it cannot live on the mandate */
    buyerAudience: text('buyer_audience').notNull(),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    bottles: integer('bottles').notNull(),
    caseConfig: integer('case_config'),
    salePricePerBottleUsd: doublePrecision('sale_price_per_bottle_usd').notNull(),
    saleTotalUsd: doublePrecision('sale_total_usd').notNull(),
    /** Frozen from the mandate: what the member agreed to receive */
    askPerBottleUsd: doublePrecision('ask_per_bottle_usd').notNull(),
    owedToOwnerUsd: doublePrecision('owed_to_owner_usd').notNull(),
    commissionPct: doublePrecision('commission_pct').notNull(),
    commissionUsd: doublePrecision('commission_usd').notNull(),
    source: settlementSource('source').notNull().default('in_app'),
    settlementId: uuid('settlement_id').references(
      () => consignmentSettlements.id,
    ),
    soldAt: timestamp('sold_at', { mode: 'date' }).notNull().defaultNow(),
    recordedBy: uuid('recorded_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('pool_sales_mandate_idx').on(table.mandateId),
    index('pool_sales_owner_idx').on(table.ownerId),
    index('pool_sales_settlement_idx').on(table.settlementId),
    index('pool_sales_sold_at_idx').on(table.soldAt),
  ],
);

export type PoolSale = typeof poolSales.$inferSelect;

/**
 * A month's payout to consignors
 *
 * Members are paid monthly, and only for sales the buyer has actually paid, so
 * a run is a batch of settlements that have reached payment_received. One Zoho
 * bill per member per run, with a line per sale.
 */
export const consignmentPayoutRuns = pgTable(
  'consignment_payout_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runNumber: text('run_number').notNull().unique(),
    periodStart: timestamp('period_start', { mode: 'date' }).notNull(),
    periodEnd: timestamp('period_end', { mode: 'date' }).notNull(),
    /** draft | approved | paid */
    status: text('status').notNull().default('draft'),
    totalUsd: doublePrecision('total_usd').notNull().default(0),
    memberCount: integer('member_count').notNull().default(0),
    approvedAt: timestamp('approved_at', { mode: 'date' }),
    approvedBy: uuid('approved_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    paidAt: timestamp('paid_at', { mode: 'date' }),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [index('consignment_payout_runs_status_idx').on(table.status)],
);

export type ConsignmentPayoutRun = typeof consignmentPayoutRuns.$inferSelect;

/**
 * A member buying wine that stays in bond
 *
 * The book transfer: beneficial ownership moves and the case does not. No
 * freight, no duty event, no customs filing, no handling — which is the whole
 * reason to build this rather than take the order by email.
 *
 * Whole cases only. `transferStockOwnership` works in cases, and a part case
 * would have to be expressed as a fraction of a row. The physical repack a part
 * case eventually needs happens at release, not here, and is charged there.
 */
export const cellarPurchases = pgTable(
  'cellar_purchases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseNumber: text('purchase_number').notNull().unique(),
    buyerPartnerId: uuid('buyer_partner_id')
      .references(() => partners.id)
      .notNull(),
    buyerName: text('buyer_name').notNull(),
    /*
      reserved → the member has 48 hours to pay
      payment_claimed → they say they have sent it; we have not seen it
      paid → an admin confirmed the money landed
      completed → ownership has moved
    */
    status: text('status').notNull().default('reserved'),
    subtotalUsd: doublePrecision('subtotal_usd').notNull().default(0),
    totalUsd: doublePrecision('total_usd').notNull().default(0),
    /*
      When the hold lapses. Forty-eight hours by default because a bank
      transfer will not always clear inside twenty-four.
    */
    reservedUntil: timestamp('reserved_until', { mode: 'date' }),
    extendedAt: timestamp('extended_at', { mode: 'date' }),
    /** The member's claim, which is not a receipt */
    paymentClaimedAt: timestamp('payment_claimed_at', { mode: 'date' }),
    paymentReference: text('payment_reference'),
    /** Someone at C&C confirming the money is actually in */
    paymentConfirmedAt: timestamp('payment_confirmed_at', { mode: 'date' }),
    paymentConfirmedBy: uuid('payment_confirmed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    completedAt: timestamp('completed_at', { mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { mode: 'date' }),
    notes: text('notes'),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('cellar_purchases_buyer_idx').on(table.buyerPartnerId),
    index('cellar_purchases_status_idx').on(table.status),
    index('cellar_purchases_reserved_until_idx').on(table.reservedUntil),
  ],
);

export type CellarPurchase = typeof cellarPurchases.$inferSelect;

/**
 * One wine on a purchase, pinned to the exact parcel it will come from
 *
 * The parcel is chosen when the order is placed, not when it is paid, because
 * that is what the reservation is against. A line that found its stock at
 * payment time could find none.
 */
export const cellarPurchaseItems = pgTable(
  'cellar_purchase_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    purchaseId: uuid('purchase_id')
      .references(() => cellarPurchases.id, { onDelete: 'cascade' })
      .notNull(),
    stockId: uuid('stock_id')
      .references(() => wmsStock.id)
      .notNull(),
    /** Set when the parcel is a member's, so the sale settles back to them */
    mandateId: uuid('mandate_id').references(() => saleMandates.id),
    mandateLotId: uuid('mandate_lot_id').references(() => saleMandateLots.id),
    /** Whose it was. Never shown to the buyer. */
    sellerPartnerId: uuid('seller_partner_id').references(() => partners.id),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: integer('vintage'),
    bottleSize: text('bottle_size'),
    caseConfig: integer('case_config'),
    cases: integer('cases').notNull(),
    bottles: integer('bottles').notNull(),
    pricePerBottleUsd: doublePrecision('price_per_bottle_usd').notNull(),
    lineTotalUsd: doublePrecision('line_total_usd').notNull(),
    reservationId: uuid('reservation_id'),
    ...timestamps,
  },
  (table) => [
    index('cellar_purchase_items_purchase_idx').on(table.purchaseId),
    index('cellar_purchase_items_stock_idx').on(table.stockId),
  ],
);

export type CellarPurchaseItem = typeof cellarPurchaseItems.$inferSelect;

/**
 * WMS Receiving Draft Status
 */
export const wmsReceivingDraftStatus = pgEnum('wms_receiving_draft_status', [
  'in_progress',
  'completed',
]);

/**
 * WMS Receiving Draft Item - individual item in a receiving draft
 */
interface WmsReceivingDraftItem {
  id: string;
  shipmentItemId: string | null;
  baseItemId: string | null;
  productName: string;
  producer?: string | null;
  vintage?: number | null;
  lwin?: string | null;
  supplierSku?: string | null; // Supplier's own reference code (e.g., W-codes from CRURATED)
  expectedCases: number;
  receivedCases: number;
  expectedBottlesPerCase: number;
  expectedBottleSizeMl: number;
  receivedBottlesPerCase: number;
  receivedBottleSizeMl: number;
  packChanged: boolean;
  isAddedItem: boolean;
  isChecked: boolean;
  /** Booked into stock already (incremental receiving) */
  isCommitted?: boolean;
  committedAt?: string;
  /** Not found on the dock; kept so a reload does not bring the line back */
  isSkipped?: boolean;
  /** The bays this line's cases were labelled for */
  locationAssignments?: {
    locationId: string;
    locationCode: string;
    cases: number;
    labelsPrinted: boolean;
    isPalletized?: boolean;
  }[];
  lotNumber?: string;
  locationId?: string;
  expiryDate?: string;
  notes?: string;
  /** URLs of photos captured during receiving (e.g., case condition, labels) */
  photos?: string[];
}

/**
 * WMS Receiving Drafts - persists in-progress receiving data
 *
 * Allows receiving to be done over multiple sessions (can take hours)
 * Items are saved as they're checked off
 */
export const wmsReceivingDrafts = pgTable(
  'wms_receiving_drafts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    shipmentId: uuid('shipment_id')
      .references(() => logisticsShipments.id)
      .notNull()
      .unique(),
    items: jsonb('items').$type<WmsReceivingDraftItem[]>().notNull(),
    notes: text('notes'),
    status: wmsReceivingDraftStatus('status').default('in_progress'),
    lastModifiedBy: uuid('last_modified_by').references(() => users.id),
    lastModifiedAt: timestamp('last_modified_at', { mode: 'date' }).notNull().defaultNow(),
    ...timestamps,
  },
  (table) => [
    index('wms_receiving_drafts_shipment_id_idx').on(table.shipmentId),
    index('wms_receiving_drafts_status_idx').on(table.status),
  ],
);

export type WmsReceivingDraft = typeof wmsReceivingDrafts.$inferSelect;
export type WmsReceivingDraftItemType = WmsReceivingDraftItem;

/**
 * Zoho Sales Order Status
 */
export const zohoSalesOrderStatus = pgEnum('zoho_sales_order_status', [
  'synced',
  'approved',
  'picking',
  'picked',
  'dispatched',
  'delivered',
  'cancelled',
]);

/**
 * Zoho Sales Orders - synced from Zoho Books
 *
 * Traditional B2B sales that originate in Zoho Books and need fulfillment.
 * These are separate from Private Client Orders (PCO).
 */
export const zohoSalesOrders = pgTable(
  'zoho_sales_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    zohoSalesOrderId: text('zoho_salesorder_id').notNull().unique(),
    salesOrderNumber: text('salesorder_number').notNull(),
    zohoCustomerId: text('zoho_customer_id').notNull(),
    customerName: text('customer_name').notNull(),
    zohoStatus: text('zoho_status').notNull(),
    status: zohoSalesOrderStatus('status').default('synced'),
    orderDate: date('order_date', { mode: 'date' }).notNull(),
    shipmentDate: date('shipment_date', { mode: 'date' }),
    referenceNumber: text('reference_number'),
    /**
     * The private client order this sales order fulfils. Set by the Zoho sync
     * (linkSalesOrdersToPcos) from the PCO's own record of the SO, or from the
     * PCO number in Reference; read this, never the reference text.
     */
    privateClientOrderId: uuid('private_client_order_id'),
    subTotal: doublePrecision('sub_total').notNull(),
    total: doublePrecision('total').notNull(),
    currencyCode: text('currency_code').default('USD'),
    shippingCharge: doublePrecision('shipping_charge'),
    discount: doublePrecision('discount'),
    notes: text('notes'),
    billingAddress: jsonb('billing_address'),
    shippingAddress: jsonb('shipping_address'),
    invoiceNumber: text('invoice_number'),
    pickListId: uuid('pick_list_id').references(() => wmsPickLists.id),
    dispatchBatchId: uuid('dispatch_batch_id').references(() => wmsDispatchBatches.id),
    zohoCreatedTime: timestamp('zoho_created_time', { mode: 'date' }),
    zohoLastModifiedTime: timestamp('zoho_last_modified_time', { mode: 'date' }),
    lastSyncAt: timestamp('last_sync_at', { mode: 'date' }),
    // Raised by the sync when Zoho edits an order that has already been released
    // to picking/picked, so the pick is reviewed instead of silently drifting.
    soModifiedAfterRelease: boolean('so_modified_after_release')
      .notNull()
      .default(false),
    soModifiedAt: timestamp('so_modified_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('zoho_sales_orders_zoho_id_idx').on(table.zohoSalesOrderId),
    index('zoho_sales_orders_so_modified_idx').on(table.soModifiedAfterRelease),
    index('zoho_sales_orders_status_idx').on(table.status),
    index('zoho_sales_orders_customer_idx').on(table.zohoCustomerId),
    index('zoho_sales_orders_dispatch_batch_idx').on(table.dispatchBatchId),
    index('zoho_sales_orders_pick_list_id_idx').on(table.pickListId),
  ],
);

export type ZohoSalesOrder = typeof zohoSalesOrders.$inferSelect;

/**
 * Zoho Sales Order Items - line items from Zoho
 */
export const zohoSalesOrderItems = pgTable(
  'zoho_sales_order_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    salesOrderId: uuid('sales_order_id')
      .references(() => zohoSalesOrders.id, { onDelete: 'cascade' })
      .notNull(),
    zohoLineItemId: text('zoho_line_item_id').notNull(),
    zohoItemId: text('zoho_item_id'),
    sku: text('sku'),
    name: text('name').notNull(),
    description: text('description'),
    rate: doublePrecision('rate').notNull(),
    quantity: integer('quantity').notNull(),
    quantityPicked: integer('quantity_picked').default(0),
    quantityShipped: integer('quantity_shipped').default(0),
    unit: text('unit'),
    discount: doublePrecision('discount'),
    itemTotal: doublePrecision('item_total').notNull(),
    lwin18: text('lwin18'),
    stockId: uuid('stock_id').references(() => wmsStock.id),
    ...timestamps,
  },
  (table) => [index('zoho_sales_order_items_order_idx').on(table.salesOrderId)],
);

export type ZohoSalesOrderItem = typeof zohoSalesOrderItems.$inferSelect;

/**
 * Zoho Invoices - synced from Zoho Books for revenue KPIs
 */
export const zohoInvoices = pgTable(
  'zoho_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    zohoInvoiceId: text('zoho_invoice_id').notNull().unique(),
    invoiceNumber: text('invoice_number').notNull(),
    zohoCustomerId: text('zoho_customer_id').notNull(),
    customerName: text('customer_name').notNull(),
    status: text('status').notNull(),
    invoiceDate: date('invoice_date', { mode: 'date' }).notNull(),
    dueDate: date('due_date', { mode: 'date' }),
    referenceNumber: text('reference_number'),
    /**
     * The invoice's own subject line, where the business writes what kind of
     * invoice it is: `CONSIGNMENT_CRURATED`, `CONSIGNMENT_MIX`.
     *
     * Not synced originally, so nothing downstream could tell a consignment
     * invoice from an outright sale — the distinction that decides whether a
     * line belongs in a consignment reconciliation at all, and the reason it
     * was done by eye against the invoices each month.
     */
    subject: text('subject'),
    /** "Consignment", "90 days" — the other marker of a consignment invoice */
    paymentTerms: text('payment_terms'),
    subTotal: doublePrecision('sub_total').notNull(),
    total: doublePrecision('total').notNull(),
    balance: doublePrecision('balance').notNull().default(0),
    currencyCode: text('currency_code').default('USD'),
    lastSyncAt: timestamp('last_sync_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('zoho_invoices_zoho_id_idx').on(table.zohoInvoiceId),
    index('zoho_invoices_date_idx').on(table.invoiceDate),
    index('zoho_invoices_status_idx').on(table.status),
  ],
);

/**
 * The balance each Zoho invoice had when #payments-received last looked
 *
 * A drop since then is a payment, posted once so no one chases a client who
 * has paid. Kept apart from zoho_invoices so the sync never touches it.
 */
export const zohoPaymentAlerts = pgTable('zoho_payment_alerts', {
  zohoInvoiceId: text('zoho_invoice_id').primaryKey(),
  announcedBalance: doublePrecision('announced_balance').notNull(),
  ...timestamps,
});

/**
 * Every Zoho payment #payments-log has seen, received or made
 *
 * A row means the payment is known; `posted` says whether it has reached
 * Slack. Payments already in Zoho when the log started are stored as posted
 * so the channel does not open with the whole history.
 */
export const zohoPaymentLog = pgTable('zoho_payment_log', {
  zohoPaymentId: text('zoho_payment_id').primaryKey(),
  direction: text('direction').$type<'received' | 'made'>().notNull(),
  posted: boolean('posted').notNull().default(false),
  ...timestamps,
});

export type ZohoInvoice = typeof zohoInvoices.$inferSelect;

// ---------------------------------------------------------------------------
// Export invoices (combined commercial invoice & packing list)
// ---------------------------------------------------------------------------

/**
 * A combined Commercial Invoice & Packing List for one consignee
 *
 * The document itself is JSON (`ExportDocument` in `_exportInvoices`), so the
 * preview and the PDF are drawn from one source and every change is an op
 * that can be shown, logged and replayed. `number` stays null until issue so a
 * discarded draft does not burn an EXP number.
 */
export const exportInvoices = pgTable(
  'export_invoices',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    number: text('number').unique(),
    zohoCustomerId: text('zoho_customer_id').notNull(),
    consigneeName: text('consignee_name').notNull(),
    status: text('status').notNull().default('draft'), // 'draft' | 'issued'
    document: jsonb('document').$type<Record<string, unknown>>().notNull(),
    version: integer('version').notNull().default(1),
    pdfUrl: text('pdf_url'),
    issuedAt: timestamp('issued_at', { mode: 'date' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('export_invoices_customer_idx').on(table.zohoCustomerId)],
);

/** Every saved state of an export invoice, with the ops and request behind it */
export const exportInvoiceVersions = pgTable(
  'export_invoice_versions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    exportInvoiceId: uuid('export_invoice_id')
      .references(() => exportInvoices.id, { onDelete: 'cascade' })
      .notNull(),
    version: integer('version').notNull(),
    document: jsonb('document').$type<Record<string, unknown>>().notNull(),
    ops: jsonb('ops').$type<unknown[]>().notNull().default([]),
    /** The words that asked for the change, when it came from a request */
    request: text('request'),
    changeSummary: text('change_summary'),
    pdfUrl: text('pdf_url'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('export_invoice_versions_unique').on(table.exportInvoiceId, table.version),
  ],
);

/**
 * The Zoho invoices an export invoice was built from, as they stood
 *
 * Invoices get reissued after the export invoice is drafted (lines dropped,
 * prices corrected). Comparing these snapshots with the synced invoice is how
 * a stale document is caught before it reaches customs.
 */
export const exportInvoiceSources = pgTable(
  'export_invoice_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    exportInvoiceId: uuid('export_invoice_id')
      .references(() => exportInvoices.id, { onDelete: 'cascade' })
      .notNull(),
    zohoInvoiceId: text('zoho_invoice_id').notNull(),
    invoiceNumber: text('invoice_number').notNull(),
    snapshotTotal: doublePrecision('snapshot_total').notNull(),
    ...timestamps,
  },
  (table) => [
    index('export_invoice_sources_export_idx').on(table.exportInvoiceId),
    index('export_invoice_sources_zoho_idx').on(table.zohoInvoiceId),
  ],
);

/**
 * How export invoices to one consignee are made
 *
 * Currency and rate, the consignee block as customs want it, and standing
 * rules — requests that were made once and should apply to every document for
 * this consignee from then on.
 */
export const exportConsigneeProfiles = pgTable('export_consignee_profiles', {
  id: uuid('id').primaryKey().defaultRandom(),
  zohoCustomerId: text('zoho_customer_id').notNull().unique(),
  displayName: text('display_name').notNull(),
  addressLines: jsonb('address_lines').$type<string[]>(),
  trn: text('trn'),
  currency: text('currency').notNull().default('AED'),
  rate: doublePrecision('rate').notNull().default(3.6725),
  /** `{ text, ops }[]`, replayed on every new draft */
  standingRules: jsonb('standing_rules').$type<{ text: string; ops: unknown[] }[]>().notNull().default([]),
  ...timestamps,
});

export type ExportInvoiceRow = typeof exportInvoices.$inferSelect;
export type ExportConsigneeProfile = typeof exportConsigneeProfiles.$inferSelect;

/**
 * Zoho Item Changes - every write the Zoho code cleanup made, for undo
 *
 * One row per write to a Zoho item: an old item renamed "… (old)" and made
 * inactive, or a new item created from Stock Explorer. A batch is one press
 * of Apply; undoing it replays the rows backwards.
 */
export const zohoItemChanges = pgTable(
  'zoho_item_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    batchId: uuid('batch_id').notNull(),
    zohoItemId: text('zoho_item_id').notNull(),
    itemName: text('item_name').notNull(),
    /** 'rename' | 'inactivate' | 'create' | 'set_customs' | 'skipped' */
    action: text('action').notNull(),
    beforeSku: text('before_sku'),
    afterSku: text('after_sku'),
    beforeName: text('before_name'),
    afterName: text('after_name'),
    /** HS code and origin before and after a 'set_customs' write */
    beforeDetails: jsonb('before_details').$type<{ upc: string | null; isbn: string | null }>(),
    afterDetails: jsonb('after_details').$type<{ upc: string | null; isbn: string | null }>(),
    reason: text('reason'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    undoneAt: timestamp('undone_at'),
    undoneBy: uuid('undone_by').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  (table) => [index('zoho_item_changes_batch_idx').on(table.batchId)],
);

// ---------------------------------------------------------------------------
// AI Agents
// ---------------------------------------------------------------------------

export const agentRunStatus = pgEnum('agent_run_status', ['running', 'completed', 'failed']);

/**
 * Agent Runs - tracks each AI agent execution
 */
export const agentRuns = pgTable(
  'agent_runs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: text('agent_id').notNull(),
    status: agentRunStatus('status').notNull().default('running'),
    startedAt: timestamp('started_at', { mode: 'date' }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { mode: 'date' }),
    error: text('error'),
    metadata: jsonb('metadata'),
    ...timestamps,
  },
  (table) => [
    index('agent_runs_agent_id_idx').on(table.agentId),
    index('agent_runs_status_idx').on(table.status),
  ],
).enableRLS();

export type AgentRun = typeof agentRuns.$inferSelect;

/**
 * Agent Outputs - briefing output stored per run
 */
export const agentOutputs = pgTable(
  'agent_outputs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: text('agent_id').notNull(),
    runId: uuid('run_id')
      .references(() => agentRuns.id, { onDelete: 'cascade' })
      .notNull(),
    type: text('type').notNull(),
    title: text('title').notNull(),
    content: text('content').notNull(),
    data: jsonb('data'),
    ...timestamps,
  },
  (table) => [
    index('agent_outputs_agent_id_idx').on(table.agentId),
    index('agent_outputs_run_id_idx').on(table.runId),
  ],
).enableRLS();

export type AgentOutput = typeof agentOutputs.$inferSelect;

/**
 * Competitor Wines - uploaded competitor price data for Scout analysis
 */
export const competitorWines = pgTable(
  'competitor_wines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    competitorName: text('competitor_name').notNull(),
    productName: text('product_name').notNull(),
    vintage: text('vintage'),
    country: text('country'),
    region: text('region'),
    bottleSize: text('bottle_size'),
    sellingPriceAed: doublePrecision('selling_price_aed'),
    sellingPriceUsd: doublePrecision('selling_price_usd'),
    quantity: integer('quantity'),
    source: text('source'),
    uploadedAt: timestamp('uploaded_at', { mode: 'date' }).notNull().defaultNow(),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    isActive: boolean('is_active').notNull().default(true),
    lwin18Match: text('lwin18_match'),
    ...timestamps,
  },
  (table) => [
    index('competitor_wines_competitor_idx').on(table.competitorName),
    index('competitor_wines_active_idx').on(table.isActive),
    index('competitor_wines_lwin18_idx').on(table.lwin18Match),
  ],
).enableRLS();

export type CompetitorWine = typeof competitorWines.$inferSelect;

/**
 * Agent Configs - key-value configuration store for agent customization
 */
export const agentConfigs = pgTable(
  'agent_configs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    agentId: text('agent_id').notNull(),
    configKey: text('config_key').notNull(),
    configValue: text('config_value').notNull(),
    updatedAt: timestamp('updated_at', { mode: 'date' }).notNull().defaultNow(),
    updatedBy: uuid('updated_by').references(() => users.id),
  },
  (table) => [
    uniqueIndex('agent_configs_agent_key_idx').on(table.agentId, table.configKey),
  ],
).enableRLS();

export type AgentConfig = typeof agentConfigs.$inferSelect;

/**
 * Supplier Wines - uploaded supplier price data for Buyer analysis
 */
export const supplierWines = pgTable(
  'supplier_wines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id').references(() => partners.id),
    partnerName: text('partner_name').notNull(),
    productName: text('product_name').notNull(),
    vintage: text('vintage'),
    country: text('country'),
    region: text('region'),
    bottleSize: text('bottle_size'),
    costPriceUsd: doublePrecision('cost_price_usd'),
    costPriceGbp: doublePrecision('cost_price_gbp'),
    costPriceEur: doublePrecision('cost_price_eur'),
    moq: integer('moq'),
    availableQuantity: integer('available_quantity'),
    source: text('source'),
    uploadedAt: timestamp('uploaded_at', { mode: 'date' }).notNull().defaultNow(),
    uploadedBy: uuid('uploaded_by').references(() => users.id),
    isActive: boolean('is_active').notNull().default(true),
    lwin18Match: text('lwin18_match'),
    ...timestamps,
  },
  (table) => [
    index('supplier_wines_partner_idx').on(table.partnerId),
    index('supplier_wines_active_idx').on(table.isActive),
    index('supplier_wines_lwin18_idx').on(table.lwin18Match),
  ],
).enableRLS();

export type SupplierWine = typeof supplierWines.$inferSelect;

/**
 * WMS Product Pricing — import price per product (one row per LWIN18)
 */
export const importPriceSource = pgEnum('import_price_source', [
  'manual',
  'shipment',
]);

/**
 * Which owner's holding of a wine is cleared for the price lists.
 *
 * The release flag used to live on `wms_product_pricing`, which is keyed on the
 * wine alone. Releasing Anne Gros therefore released everybody's Anne Gros —
 * so a consignment belonging to another client was published because C&C had
 * released its own stock of the same wine, and nothing on any screen said the
 * two were connected.
 *
 * Keyed on the pack-agnostic wine key rather than the full LWIN18, for the same
 * reason prices are: releasing a wine releases the wine, not one pack of it.
 */
export const wmsPricingReleases = pgTable(
  'wms_pricing_releases',
  {
    /** wine-vintage-size, as `lwinPakKey` computes it */
    lwinKey: text('lwin_key').notNull(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => partners.id, { onDelete: 'cascade' }),
    releasedAt: timestamp('released_at', { mode: 'date' }).notNull().defaultNow(),
    releasedBy: uuid('released_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('wms_pricing_releases_key_owner_idx').on(
      table.lwinKey,
      table.ownerId,
    ),
    index('wms_pricing_releases_owner_idx').on(table.ownerId),
  ],
).enableRLS();

export type WmsPricingRelease = typeof wmsPricingReleases.$inferSelect;

export const wmsProductPricing = pgTable(
  'wms_product_pricing',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    lwin18: text('lwin18').notNull().unique(),
    importPricePerBottle: doublePrecision('import_price_per_bottle').notNull(),
    /** Manual per-SKU landed-cost adjustment: landed = import + logistics + override */
    costOverridePerBottle: doublePrecision('cost_override_per_bottle'),
    /** Per-line logistics $/btl override; null = fall back to owner/global logistics */
    logisticsPerBottle: doublePrecision('logistics_per_bottle'),
    /** FZ→mainland transfer fee $/btl; null = the $2.50 default is applied in pricing */
    transferPricePerBottle: doublePrecision('transfer_price_per_bottle'),
    sellingPricePerBottle: doublePrecision('selling_price_per_bottle'),
    /** Bespoke per-line margin % over landed (Spirits/RTD only): sell = landed / (1 - pct/100) */
    sellMarginPct: doublePrecision('sell_margin_pct'),
    /** Per-line B2B margin %, overriding the band for this wine. */
    b2bMarginPct: doublePrecision('b2b_margin_pct'),
    /** Per-line Private Client margin %, overriding the band for this wine. */
    pcMarginPct: doublePrecision('pc_margin_pct'),
    /**
     * When the commercial team released this wine to the price lists.
     *
     * Null = not released: it stays OFF every customer-facing surface. Stock
     * used to reach the sheet the moment it was inbounded, before freight was
     * allocated or a margin set, which published a price barely above the buy
     * price — and then moved it once the real costs landed.
     *
     * Re-costing no longer clears it: the Pricing Manager flags a wine whose
     * cost changed after release instead. Landed stock is listed without one;
     * only in-transit lines are gated on it (see _wms/PRICING.md).
     */
    pricingReleasedAt: timestamp('pricing_released_at', { mode: 'date' }),
    pricingReleasedBy: uuid('pricing_released_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    importPriceSource: importPriceSource('import_price_source')
      .notNull()
      .default('manual'),
    shipmentItemId: uuid('shipment_item_id').references(
      () => logisticsShipmentItems.id,
      { onDelete: 'set null' },
    ),
    notes: text('notes'),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('wms_product_pricing_lwin18_idx').on(table.lwin18),
  ],
).enableRLS();

export type WmsProductPricing = typeof wmsProductPricing.$inferSelect;

/**
 * One owner's own pricing of a wine that more than one owner holds
 *
 * `wms_product_pricing` is one row per wine, so an override or margin set for
 * Crurated's Montille Bourgogne Blanc changed Ihab's as well. The first time a
 * shared wine is priced for one owner, every holder gets a row here copied
 * from the shared one; from then on each owner's row is read instead of the
 * shared row and changes alone. A wine one owner holds never gets a row here.
 *
 * Keyed on the pack-agnostic key (LWIN7-vintage-size), like every pricing read.
 * No RLS: the pooled connection does not honour the owner's bypass, which once
 * made every pricing write fail silently.
 */
export const wmsOwnerProductPricing = pgTable(
  'wms_owner_product_pricing',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    pakKey: text('pak_key').notNull(),
    lwin18: text('lwin18').notNull(),
    importPricePerBottle: doublePrecision('import_price_per_bottle'),
    costOverridePerBottle: doublePrecision('cost_override_per_bottle'),
    logisticsPerBottle: doublePrecision('logistics_per_bottle'),
    transferPricePerBottle: doublePrecision('transfer_price_per_bottle'),
    sellingPricePerBottle: doublePrecision('selling_price_per_bottle'),
    sellMarginPct: doublePrecision('sell_margin_pct'),
    b2bMarginPct: doublePrecision('b2b_margin_pct'),
    pcMarginPct: doublePrecision('pc_margin_pct'),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('wms_owner_product_pricing_unique').on(table.ownerId, table.pakKey),
  ],
);

export type WmsOwnerProductPricing = typeof wmsOwnerProductPricing.$inferSelect;

/**
 * Every change to a price or a pricing rate: who, when, from what, to what
 *
 * The pricing tables keep only their latest value and editor, so a margin
 * moved between an order and today left nothing to say what had changed
 * (SO-00277, Dec 2026). Written beside each pricing write, never read by the
 * pricing itself.
 *
 * `scope` says what the change reaches: one wine (`wine`), every wine an owner
 * holds (`owner_rates`), the margin tiers (`bands`), or a bulk margin run
 * (`bulk`). Values are per bottle in USD, or a percentage for `*Pct` fields.
 */
export const wmsPricingChanges = pgTable(
  'wms_pricing_changes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    scope: text('scope').notNull(),
    ownerId: uuid('owner_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    pakKey: text('pak_key'),
    lwin18: text('lwin18'),
    productName: text('product_name'),
    field: text('field').notNull(),
    oldValue: doublePrecision('old_value'),
    newValue: doublePrecision('new_value'),
    note: text('note'),
    changedBy: uuid('changed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('wms_pricing_changes_created_idx').on(table.createdAt),
    index('wms_pricing_changes_pak_idx').on(table.pakKey),
  ],
);

export const wmsOwnerPricing = pgTable(
  'wms_owner_pricing',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    lwin18: text('lwin18').notNull(),
    ownerId: uuid('owner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    pcSellingPricePerBottle: doublePrecision(
      'pc_selling_price_per_bottle',
    ).notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('wms_owner_pricing_lwin18_owner_idx').on(
      table.lwin18,
      table.ownerId,
    ),
    index('wms_owner_pricing_owner_id_idx').on(table.ownerId),
  ],
).enableRLS();

export type WmsOwnerPricing = typeof wmsOwnerPricing.$inferSelect;

/**
 * Per-owner pricing settings — logistics cost, in-bond margin and PC margin
 * applied to that owner's stock in the Pricing Manager (e.g. Crurated vs Cru).
 */
/**
 * Margin bands: the margin to take on a wine, chosen by what it cost.
 *
 * A single flat percentage priced a $60 Kirwan and a $700 Margaux the same way,
 * which is neither how the trade prices fine wine nor how C&C wants to sell it.
 * A band applies to every wine whose landed cost per bottle falls in its range;
 * a per-line override on wms_product_pricing always wins over the band.
 *
 * `ownerId` null = the house band, used when an owner has none of its own.
 * `maxLandedPerBottle` null = no upper limit.
 */
export const wmsPricingBands = pgTable(
  'wms_pricing_bands',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id').references(() => partners.id, {
      onDelete: 'cascade',
    }),
    minLandedPerBottle: doublePrecision('min_landed_per_bottle')
      .notNull()
      .default(0),
    maxLandedPerBottle: doublePrecision('max_landed_per_bottle'),
    b2bMarginPct: doublePrecision('b2b_margin_pct').notNull(),
    pcMarginPct: doublePrecision('pc_margin_pct').notNull(),
    updatedBy: uuid('updated_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    index('wms_pricing_bands_owner_idx').on(table.ownerId),
    index('wms_pricing_bands_min_idx').on(table.minLandedPerBottle),
  ],
);

export type WmsPricingBand = typeof wmsPricingBands.$inferSelect;

export const wmsOwnerPricingSettings = pgTable('wms_owner_pricing_settings', {
  ownerId: uuid('owner_id')
    .primaryKey()
    .references(() => partners.id, { onDelete: 'cascade' }),
  logisticsPerBottle: doublePrecision('logistics_per_bottle').notNull().default(25),
  inbondMarginPct: doublePrecision('inbond_margin_pct').notNull().default(10),
  pcMarginPct: doublePrecision('pc_margin_pct'),
  updatedBy: uuid('updated_by').references(() => users.id, {
    onDelete: 'set null',
  }),
  ...timestamps,
});

export type WmsOwnerPricingSettings = typeof wmsOwnerPricingSettings.$inferSelect;

/* -------------------------------------------------------------------------- */
/*                            STOCK TRIANGULATION                             */
/* -------------------------------------------------------------------------- */

/**
 * The five monthly/quarterly inputs that feed the stock triangulation.
 *
 * Flow inputs accumulate over time; snapshot inputs are point-in-time counts
 * that get compared against the running calculation.
 *
 * - `cc_opening`     flow     — stock C&C holds for the owner (shipment packing lists / WMS receipts)
 * - `cc_sales_to_cd` flow     — what C&C invoiced City Drinks (Zoho invoice export)
 * - `cc_count`       snapshot — C&C physical count (quarterly, export from the WMS)
 * - `cd_sales`       flow     — what City Drinks sold to consumers (their monthly sheet)
 * - `cd_count`       snapshot — stock City Drinks declare on hand (their monthly sheet)
 */
export const triImportKind = pgEnum('tri_import_kind', [
  'cc_opening',
  'cc_sales_to_cd',
  'cc_count',
  'cd_sales',
  'cd_count',
  /**
   * What the wine's owner has invoiced us for.
   *
   * The database has carried this since migrate.mjs added it; the declaration
   * here did not, so the two had drifted. A `drizzle-kit generate` would have
   * tried to recreate the type without it.
   */
  'owner_invoice',
]);

export const triImportStatus = pgEnum('tri_import_status', ['draft', 'committed']);

export const triPeriodStatus = pgEnum('tri_period_status', ['open', 'locked']);

/**
 * The consignment programme every triangulated row belongs to.
 *
 * Fixed so it can be a column default: the tool was built for Crurated alone,
 * and every existing row is theirs. Defaulting the tenancy key means the
 * controllers keep inserting valid rows untouched while the multi-client work
 * lands around them, rather than needing all forty of them changed at once.
 */
export const CRURATED_PROGRAMME_ID = '11111111-1111-1111-1111-111111111111';

/**
 * One consignor's stock, held by a custodian, sold through an outlet.
 *
 * The reconciliation was written for exactly one of these — Crurated's stock,
 * in C&C's warehouse, sold by City Drinks — with the parties named in enum
 * values and pinned in browser localStorage. Naming them here is what lets a
 * second client exist, and what lets C&C be the consignor on its own
 * programmes rather than only ever the custodian.
 *
 * The partner references are nullable because a consignor may be trading long
 * before anyone creates a `partners` row for them; `name` carries the identity
 * until one exists.
 */
export const triProgrammes = pgTable(
  'tri_programmes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    /** Whose stock it is — Crurated, Cru Wine, Cult Wines, or C&C itself */
    consignorId: uuid('consignor_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    /** Who physically holds it — normally C&C */
    custodianId: uuid('custodian_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    /** Who sells it on — City Drinks, or another retailer */
    outletId: uuid('outlet_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    /**
     * How this programme's stock is identified in the WMS and in Zoho.
     *
     * Both were per-browser localStorage values, so two people could read the
     * same page and get different figures, and neither was recoverable if the
     * browser was cleared.
     */
    wmsOwnerMatch: text('wms_owner_match'),
    zohoCustomerMatch: text('zoho_customer_match'),
    /**
     * Which code is canonical for this programme: `w_code` or `lwin`.
     *
     * Only Crurated issue W codes. Everyone else is identified by LWIN, which
     * is what the WMS falls back to already — `wms_stock.supplier_sku` is empty
     * on every row today.
     */
    identityStrategy: text('identity_strategy').notNull().default('lwin'),
    /**
     * Which inputs this programme has, and therefore what its figures mean.
     *
     * `warehouse` is Crurated's shape: five inputs, because C&C physically
     * hold the stock, so there is an opening position and a count to check the
     * calculation against.
     *
     * `consignment` is two: what was invoiced out to distributors, and what
     * those distributors report as sold. Unsold is the difference. There is no
     * warehouse leg to reconcile — we are tracking the stock, not holding it —
     * so demanding five inputs would leave the client permanently short of
     * three that will never exist, and the Received / On hand / WMS columns
     * would be answering a question nobody asked.
     */
    inputProfile: text('input_profile').notNull().default('warehouse'),
    /**
     * Which `CONSIGNMENT_*` tag on an invoice subject means this client.
     *
     * The invoice states its owner and the line records it, but nothing said
     * which programme that owner is. Derived from the programme's name it
     * works for Cult Wines and breaks on C&C, whose name shares no letters
     * with its tag — so it is stated once here rather than inferred twice.
     */
    consignmentTag: text('consignment_tag'),
    /**
     * Whether this client takes lines no tag claims.
     *
     * A `CONSIGNMENT_MIX` invoice names no owner per line, and one recognised
     * only by its payment terms names none at all. Those have always landed
     * with Crurated, so Crurated keeps them and nothing moves except wine that
     * now has a rightful owner elsewhere.
     */
    takesUnattributed: boolean('takes_unattributed').notNull().default(false),
    isActive: boolean('is_active').notNull().default(true),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [index('tri_programmes_consignor_id_idx').on(table.consignorId)],
);

export type TriProgramme = typeof triProgrammes.$inferSelect;

/**
 * Canonical SKU registry for triangulation, keyed on the internal W code.
 *
 * Every other party's product code (City Drinks' CD codes, Zoho item codes)
 * resolves to one of these rows via `tri_sku_aliases`, so all five inputs can
 * be summed on a single identifier.
 */
export const triSkus = pgTable(
  'tri_skus',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programmeId: uuid('programme_id')
      .references(() => triProgrammes.id, { onDelete: 'cascade' })
      .notNull()
      .default(CRURATED_PROGRAMME_ID),
    /**
     * Internal W code — canonical for Crurated, absent for everyone else.
     *
     * Only Crurated issue them. A programme on the `lwin` strategy identifies
     * its wines by LWIN instead, so this is nullable and the unique index below
     * treats those NULLs as distinct, which is what lets a client exist without
     * inventing house codes for them.
     */
    wCode: text('w_code'),
    lwin18: text('lwin18'),
    productName: text('product_name').notNull(),
    producer: text('producer'),
    vintage: integer('vintage'),
    bottleSize: text('bottle_size').default('750ml'),
    // Bottles per case, used to convert case-denominated import lines to bottles
    caseConfig: integer('case_config').notNull().default(6),
    ownerName: text('owner_name').default('Crurated'),
    /**
     * When the Zoho item master was put right for this wine.
     *
     * Cannot be inferred: a sales order line keeps the SKU it was raised
     * under, so correcting an item never shows up in the history the
     * reconciliation reads. Someone has to say it was done.
     */
    zohoCleanedAt: timestamp('zoho_cleaned_at', { mode: 'date' }),
    isActive: boolean('is_active').notNull().default(true),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    index('tri_skus_lwin18_idx').on(table.lwin18),
    index('tri_skus_product_name_idx').on(table.productName),
    index('tri_skus_programme_id_idx').on(table.programmeId),
    // Was globally unique, which would have let one client's code block another's
    uniqueIndex('tri_skus_programme_w_code_unique').on(
      table.programmeId,
      table.wCode,
    ),
    // The identity a `lwin` programme is looked up by. Deliberately not unique:
    // Crurated already carry duplicate-LWIN pairs (the Masseria Alfano split
    // SKU among them), and a constraint that fails to build would take the
    // deploy down with it. Uniqueness here is a clean-up goal, not a gate.
    index('tri_skus_programme_lwin18_idx').on(table.programmeId, table.lwin18),
  ],
);

export type TriSku = typeof triSkus.$inferSelect;

/**
 * Alias codes that map an external party's product code to a W code.
 *
 * `normalized_code` is the uppercased, punctuation-stripped form used for
 * lookups so "cd-1234" and "CD 1234" resolve to the same SKU.
 */
export const triSkuAliases = pgTable(
  'tri_sku_aliases',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programmeId: uuid('programme_id')
      .references(() => triProgrammes.id, { onDelete: 'cascade' })
      .notNull()
      .default(CRURATED_PROGRAMME_ID),
    skuId: uuid('sku_id')
      .references(() => triSkus.id, { onDelete: 'cascade' })
      .notNull(),
    // Which party's code this is: city_drinks | zoho | crurated | packing_list | other
    source: text('source').notNull().default('city_drinks'),
    aliasCode: text('alias_code').notNull(),
    normalizedCode: text('normalized_code').notNull(),
    aliasName: text('alias_name'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('tri_sku_aliases_sku_id_idx').on(table.skuId),
    // Scoped to the programme: two clients can each use "ABC123" for their own wine
    uniqueIndex('tri_sku_aliases_programme_source_code_unique').on(
      table.programmeId,
      table.source,
      table.normalizedCode,
    ),
  ],
);

export type TriSkuAlias = typeof triSkuAliases.$inferSelect;

/**
 * A reporting period (normally a calendar month). Locking a period freezes the
 * inputs assigned to it so a signed-off reconciliation cannot drift.
 */
export const triPeriods = pgTable(
  'tri_periods',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    programmeId: uuid('programme_id')
      .references(() => triProgrammes.id, { onDelete: 'cascade' })
      .notNull()
      .default(CRURATED_PROGRAMME_ID),
    label: text('label').notNull(),
    periodStart: date('period_start').notNull(),
    periodEnd: date('period_end').notNull(),
    status: triPeriodStatus('status').notNull().default('open'),
    notes: text('notes'),
    lockedAt: timestamp('locked_at', { mode: 'date' }),
    lockedBy: uuid('locked_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('tri_periods_period_end_idx').on(table.periodEnd),
    // Each programme keeps its own calendar, and locks it on its own schedule
    uniqueIndex('tri_periods_programme_label_unique').on(
      table.programmeId,
      table.label,
    ),
  ],
);

export type TriPeriod = typeof triPeriods.$inferSelect;

/**
 * One uploaded file (or WMS sync) of one input kind.
 *
 * Imports land as `draft` so unmapped codes can be resolved first; only
 * `committed` imports feed the reconciliation.
 */
export const triImports = pgTable(
  'tri_imports',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /**
     * Carried on the import rather than the line: an import is one file or one
     * sync from one party, so every line in it belongs to the same programme.
     */
    programmeId: uuid('programme_id')
      .references(() => triProgrammes.id, { onDelete: 'cascade' })
      .notNull()
      .default(CRURATED_PROGRAMME_ID),
    periodId: uuid('period_id').references(() => triPeriods.id, {
      onDelete: 'set null',
    }),
    kind: triImportKind('kind').notNull(),
    status: triImportStatus('status').notNull().default('draft'),
    fileName: text('file_name'),
    sourceRef: text('source_ref'),
    // Which party's product codes this file uses, so re-mapping after a new
    // alias is added looks the codes up in the right namespace
    aliasSource: text('alias_source').notNull().default('city_drinks'),
    // Effective date of the data: the count date for snapshots, the period end
    // for flows. Drives every "as at" cut-off in the reconciliation.
    asOfDate: date('as_of_date').notNull(),
    rowCount: integer('row_count').notNull().default(0),
    mappedRowCount: integer('mapped_row_count').notNull().default(0),
    totalBottles: doublePrecision('total_bottles').notNull().default(0),
    notes: text('notes'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    committedAt: timestamp('committed_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('tri_imports_period_id_idx').on(table.periodId),
    index('tri_imports_kind_idx').on(table.kind),
    index('tri_imports_as_of_date_idx').on(table.asOfDate),
    index('tri_imports_programme_id_idx').on(table.programmeId),
  ],
);

export type TriImport = typeof triImports.$inferSelect;

/**
 * A single row from an import, normalised to bottles.
 *
 * `quantity` / `unit` keep what the source file actually said (cases on a
 * packing list, bottles on the City Drinks sales sheet) for audit; every
 * calculation uses `quantity_bottles`.
 */
export const triImportLines = pgTable(
  'tri_import_lines',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    importId: uuid('import_id')
      .references(() => triImports.id, { onDelete: 'cascade' })
      .notNull(),
    skuId: uuid('sku_id').references(() => triSkus.id, { onDelete: 'set null' }),
    rawCode: text('raw_code'),
    normalizedCode: text('normalized_code'),
    rawDescription: text('raw_description'),
    rawVintage: text('raw_vintage'),
    quantity: doublePrecision('quantity').notNull().default(0),
    unit: text('unit').notNull().default('bottle'),
    caseConfig: integer('case_config'),
    quantityBottles: doublePrecision('quantity_bottles').notNull().default(0),
    unitPrice: doublePrecision('unit_price'),
    currency: text('currency'),
    docRef: text('doc_ref'),
    docDate: date('doc_date'),
    /**
     * Whose wine this line is, as the source document itself declared it.
     *
     * A `CONSIGNMENT_CRURATED` invoice states its owner outright, and that is
     * better evidence than the SKU's — which defaults to Crurated for every
     * wine and so cannot be trusted to split a statement by owner. Null on a
     * `CONSIGNMENT_MIX`, where the document declares nothing per line and the
     * SKU is all there is.
     */
    statedOwnerName: text('stated_owner_name'),
    // mapped | unmapped | ignored
    status: text('status').notNull().default('unmapped'),
    raw: jsonb('raw'),
    ...timestamps,
  },
  (table) => [
    index('tri_import_lines_import_id_idx').on(table.importId),
    index('tri_import_lines_sku_id_idx').on(table.skuId),
    index('tri_import_lines_normalized_code_idx').on(table.normalizedCode),
    index('tri_import_lines_status_idx').on(table.status),
  ],
);

export type TriImportLine = typeof triImportLines.$inferSelect;

/* ═══════════════════════════════════════════════════════════════════════════
 * SALES QUOTES — team-built, client-facing offer pages
 *
 * Distinct from `quotes` above: that table drives the partner buy-request
 * workflow (buy request -> C&C review -> PO -> payment) and outputs a PDF.
 * These are outbound sales offers rendered with the standard branded template
 * and served publicly at /q/<slug>. Built in /platform/admin/quote-builder.
 * ═══════════════════════════════════════════════════════════════════════════ */

export const salesQuoteStatus = pgEnum('sales_quote_status', [
  'draft',
  'published',
  'archived',
]);

/** One selectable line on a sales quote. Prices are per BOTTLE, In Bond USD. */
export interface SalesQuoteLine {
  lwin18: string;
  wine: string;
  vintage: string;
  /** bottle volume in cl — 75, 150, 300… */
  size: number;
  /** bottles per case */
  pack: number;
  /** available BOTTLES */
  avail: number;
  /** pre-filled quantity in bottles; 0 = open offer, client selects */
  qty: number;
  busd: number;
  baed?: number;
  cusd?: number;
  caed?: number;
  /** section heading this line sits under */
  region: string;
  promo?: boolean;
  /** private-client badge */
  pc?: boolean;
  /** overrides the stock-location chip text, e.g. "C&C UK Warehouse" */
  loc?: string;
  note?: string;
  oos?: boolean;
}

/** Template toggles — mirror the cfg keys the Python builder reads. */
export interface SalesQuoteOptions {
  /** true = drop pack from Format and hide the Case column */
  bottlesOnly?: boolean;
  /** Avail column shows the offered qty rather than free stock */
  offered?: boolean;
  /** priced and ordered per bottle vs per case */
  orderUnit?: 'bottle' | 'case';
  /** chip every line with where the wine physically is */
  stockStatus?: boolean;
  pcLabel?: string;
  whLabel?: string;
  ibLabel?: string;
  /** explicit section order; unlisted sections fall to the end */
  regionOrder?: string[];
  priceBasis?: string;
  leadNote?: string;
  /** browser/OG title; defaults to "<h1> — Craft & Culture" */
  title?: string;
  /**
   * A trailing derived price column, e.g. the client's own onward UAE price.
   * Standard on The Bottle Store quotes: { label: 'TBS UAE', multiplier: 1.18 }.
   */
  extraCol?: { label: string; multiplier: number };
  /**
   * Client-side sales-scenario toggle, e.g. [0.2, 0.25]. Adds "Sell @ N% GP"
   * and the cash profit at that GP, computed off `extraCol` (the client's cost)
   * where present. Off by default so a quote is not cluttered.
   */
  gpScenarios?: number[];
  /** overrides the default "30 days from date of invoice" payment line */
  paymentTerms?: string;
  /** extra free-text terms appended to the generated ones */
  extraTerms?: string[];
  /**
   * Set when the quote was published with a line at or under landed cost:
   * the reason typed, and the lines as they stood then. Staff only; never
   * rendered on the client page.
   */
  belowCost?: {
    reason: string;
    at: string;
    by: string | null;
    lines: { lwin18: string; wine: string; busd: number; landed: number }[];
  };
  /** When the link first went out: stamped on first publish (ISO) */
  sentAt?: string;
  /** Last time someone other than staff opened the client page (ISO) */
  viewedAt?: string;
  /** First time someone other than staff opened it (ISO) */
  firstViewedAt?: string;
  /** Client opens of the page, staff excluded */
  viewCount?: number;
  /** The client's acceptance from the page, quantities in bottles */
  acceptance?: SalesQuoteAcceptance;
  /** Marked lost by staff, with why */
  lost?: { at: string; by: string | null; reason: string };
  /** The Zoho draft raised from the acceptance */
  zohoDraft?: {
    salesOrderId: string | null;
    salesOrderNumber: string | null;
    at: string;
    by: string | null;
    held: boolean;
  };
}

/** What a client accepted on the /q page */
export interface SalesQuoteAcceptance {
  /** ISO time the client submitted */
  acceptedAt: string;
  /** "Name, Company" as typed */
  acceptedBy: string;
  name: string;
  company: string;
  email?: string;
  note?: string;
  lines: {
    lwin18: string;
    wine: string;
    vintage: string;
    /** bottles the client is taking */
    bottles: number;
    /** units as the client chose them on the page (bottles or cases) */
    units: number;
    busd: number;
  }[];
  totalUsd: number;
}

export const salesQuotes = pgTable(
  'sales_quotes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** public URL segment — /q/<slug> */
    slug: text('slug').notNull(),
    status: salesQuoteStatus('status').notNull().default('draft'),
    quoteRef: text('quote_ref').notNull(),
    client: text('client').notNull(),
    clientCompany: text('client_company'),
    contactName: text('contact_name'),
    contactEmail: text('contact_email'),
    eyebrow: text('eyebrow').notNull().default('Indicative Quotation'),
    h1: text('h1').notNull().default('Fine Wine Quotation'),
    subtitle: text('subtitle'),
    validUntil: date('valid_until'),
    promoUntil: date('promo_until'),
    lines: jsonb('lines').$type<SalesQuoteLine[]>().notNull().default([]),
    options: jsonb('options').$type<SalesQuoteOptions>().notNull().default({}),
    /** denormalised for the dashboard, recomputed on save */
    totalBottles: integer('total_bottles').notNull().default(0),
    totalUsd: doublePrecision('total_usd').notNull().default(0),
    publishedAt: timestamp('published_at', { mode: 'date' }),
    createdBy: uuid('created_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('sales_quotes_slug_idx').on(table.slug),
    index('sales_quotes_status_idx').on(table.status),
    index('sales_quotes_client_idx').on(table.client),
    index('sales_quotes_created_by_idx').on(table.createdBy),
  ],
);

export type SalesQuote = typeof salesQuotes.$inferSelect;
export type NewSalesQuote = typeof salesQuotes.$inferInsert;

/* ═══════════════════════════════════════════════════════════════════════════
   CONSIGNMENT
   ───────────────────────────────────────────────────────────────────────────
   Wine we own, or hold for an owner, placed with a retail outlet on
   consignment. Four positions per wine: what went Out to the outlet, what they
   still Hold, what they Sold, and what the owner has Billed us and been paid.

   The unit that carries the rules is neither the owner nor the outlet but the
   pairing — Crurated are open-ended at City Drinks and 90 days at The Bottle
   Store, so terms cannot belong to either alone. That pairing is an
   arrangement, and every movement hangs off one.

   Deliberately separate from `tri_*`, which reconciles Crurated's warehouse
   stock and stays in service until this is proven against real months.
   ═══════════════════════════════════════════════════════════════════════════ */

/** A movement is one line of one document, in bottles */
export const consMovementKind = pgEnum('cons_movement_kind', [
  /** Invoiced out to the outlet */
  'out',
  /** The outlet sold it on to a consumer */
  'sold',
  /** The owner invoiced us for wine that sold */
  'billed',
  /** Credited back — damaged stock, a correction. No UI yet; see CONSIGNMENT.md */
  'credit',
]);

export const consOutlets = pgTable('cons_outlets', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  partnerId: uuid('partner_id').references(() => partners.id, {
    onDelete: 'set null',
  }),
  /**
   * How their stock position reaches us: `api` or `upload`.
   *
   * City Drinks publish a live feed; others send a spreadsheet. The ledger is
   * identical either way — only the connector differs.
   */
  connector: text('connector').notNull().default('upload'),
  apiUrl: text('api_url'),
  /**
   * The environment variable holding the token, never the token itself.
   * A credential in a database row is a credential in every backup of it.
   */
  apiTokenEnv: text('api_token_env'),
  /** What their figures count. City Drinks count bottles; we invoice cases. */
  units: text('units').notNull().default('bottle'),
  /** Which code vocabulary their files speak, for alias matching */
  aliasSource: text('alias_source').notNull().default('city_drinks'),
  /** Matched against the Zoho customer name when reading our invoices to them */
  zohoCustomerMatch: text('zoho_customer_match'),
  isActive: boolean('is_active').notNull().default(true),
  notes: text('notes'),
  ...timestamps,
});

export type ConsOutlet = typeof consOutlets.$inferSelect;

export const consOwners = pgTable('cons_owners', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  partnerId: uuid('partner_id').references(() => partners.id, {
    onDelete: 'set null',
  }),
  /**
   * The tag that names this owner on a document — CC, CRU, CULT, CRURATED, RARE.
   *
   * Unique, so resolving a tag to an owner is a join rather than a lookup table
   * copied into three places, which is how the old tool came to have five
   * disagreeing answers to "whose wine is this?".
   */
  consignmentTag: text('consignment_tag').unique(),
  /** Other spellings seen on documents, so one owner is not two */
  ownerAliases: text('owner_aliases').array(),
  /** Matched against `wms_stock.owner_name` — every owner's wine lands with us first */
  wmsOwnerMatch: text('wms_owner_match'),
  /** Takes lines no document attributed. Exactly one owner should. */
  takesUnattributed: boolean('takes_unattributed').notNull().default(false),
  isActive: boolean('is_active').notNull().default(true),
  notes: text('notes'),
  ...timestamps,
});

export type ConsOwner = typeof consOwners.$inferSelect;

/**
 * The consignment agreement: this owner's wine, at this outlet, on these terms.
 *
 * Terms live here because they belong to neither party alone — Crurated are
 * open-ended at City Drinks and 90 days at The Bottle Store.
 */
export const consArrangements = pgTable(
  'cons_arrangements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ownerId: uuid('owner_id')
      .references(() => consOwners.id, { onDelete: 'cascade' })
      .notNull(),
    outletId: uuid('outlet_id')
      .references(() => consOutlets.id, { onDelete: 'cascade' })
      .notNull(),
    /**
     * Days from invoice until payment falls due, or month end if sold before.
     * Null is open-ended: settle when it sells, and never age it.
     */
    termsDays: integer('terms_days'),
    startedOn: date('started_on'),
    isActive: boolean('is_active').notNull().default(true),
    notes: text('notes'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cons_arrangements_owner_outlet_unique').on(
      table.ownerId,
      table.outletId,
    ),
    index('cons_arrangements_outlet_idx').on(table.outletId),
  ],
);

export type ConsArrangement = typeof consArrangements.$inferSelect;

export const consMovements = pgTable(
  'cons_movements',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    arrangementId: uuid('arrangement_id')
      .references(() => consArrangements.id, { onDelete: 'cascade' })
      .notNull(),
    kind: consMovementKind('kind').notNull(),
    /** The wine's identity. Names are for reading, LWIN is for matching. */
    lwin18: text('lwin18'),
    productName: text('product_name').notNull(),
    /** The outlet's own code for it, e.g. City Drinks' CDR… */
    outletCode: text('outlet_code'),
    /**
     * Bottles, always — `sourceQty * pack`, computed once at ingestion.
     *
     * The outlet counts bottles and we invoice cases, so pack size is the only
     * multiplier in the system and the quietest way to be wrong by six.
     */
    bottles: doublePrecision('bottles').notNull().default(0),
    /** What the document actually said, kept so a misread pack is a correction */
    sourceQty: doublePrecision('source_qty'),
    sourceUnit: text('source_unit'),
    pack: integer('pack'),
    /** True when the pack was inferred rather than stated on the document */
    packAssumed: boolean('pack_assumed').notNull().default(false),
    /** Per the unit sold, as the document states it — never per bottle */
    unitPrice: doublePrecision('unit_price'),
    currency: text('currency'),
    docRef: text('doc_ref'),
    docDate: date('doc_date'),
    /** Where the line came from: `zoho-invoices`, `cd-api`, an upload id */
    source: text('source'),
    /**
     * Why this owner, in the words `resolveOwner` used.
     *
     * A line that went to an owner because nobody named it reads exactly like
     * one the invoice named, and the difference is who gets paid. Kept so the
     * guess can be seen as a guess.
     */
    ownerReason: text('owner_reason'),
    raw: jsonb('raw'),
    ...timestamps,
  },
  (table) => [
    index('cons_movements_arrangement_idx').on(table.arrangementId),
    index('cons_movements_kind_date_idx').on(table.kind, table.docDate),
    index('cons_movements_lwin18_idx').on(table.lwin18),
    index('cons_movements_outlet_code_idx').on(table.outletCode),
  ],
);

export type ConsMovement = typeof consMovements.$inferSelect;

/**
 * What an outlet holds, as at a moment.
 *
 * A position, not an event — which is why it is not a movement. Snapshots are
 * also how Sold is derived: the difference between two of them, less what we
 * delivered in between. The feed carries no history, so a boundary missed is a
 * boundary gone; the job runs daily rather than monthly for that reason.
 */
export const consSnapshots = pgTable(
  'cons_snapshots',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    outletId: uuid('outlet_id')
      .references(() => consOutlets.id, { onDelete: 'cascade' })
      .notNull(),
    takenAt: timestamp('taken_at', { mode: 'date' }).notNull(),
    outletCode: text('outlet_code').notNull(),
    ourCode: text('our_code'),
    lwin18: text('lwin18'),
    productName: text('product_name'),
    bottlesOnHand: doublePrecision('bottles_on_hand').notNull().default(0),
    bottlesInTransit: doublePrecision('bottles_in_transit').notNull().default(0),
    /**
     * `consigned` or `bought`.
     *
     * The same wine sits at City Drinks under both at once — 50 codes exist as
     * CCW101 and CCW101CON. Keying on the wine alone would merge their own
     * stock into ours, which is the check this whole module exists to make.
     * A line moving from consigned to bought is a purchase, not a sale.
     */
    regime: text('regime').notNull().default('consigned'),
    soldLast30d: doublePrecision('sold_last_30d'),
    soldLast90d: doublePrecision('sold_last_90d'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cons_snapshots_outlet_taken_code_unique').on(
      table.outletId,
      table.takenAt,
      table.outletCode,
    ),
    index('cons_snapshots_outlet_taken_idx').on(table.outletId, table.takenAt),
    index('cons_snapshots_our_code_idx').on(table.ourCode),
  ],
);

export type ConsSnapshot = typeof consSnapshots.$inferSelect;

/**
 * Bills from Zoho — what an owner has invoiced us, and whether it is paid
 *
 * Mirrors `zohoInvoices` on the other side of the ledger. An owner's invoice
 * for consigned wine that sold IS a supplier bill, so once it is in Zoho the
 * question "has Cru billed us?" is "does a bill exist", and "have we paid?" is
 * its balance. The accounts and the reconciliation then agree by construction
 * rather than by someone keeping two records in step.
 */
export const zohoBills = pgTable(
  'zoho_bills',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    zohoBillId: text('zoho_bill_id').notNull().unique(),
    billNumber: text('bill_number').notNull(),
    zohoVendorId: text('zoho_vendor_id'),
    vendorName: text('vendor_name').notNull(),
    status: text('status').notNull(),
    billDate: date('bill_date').notNull(),
    dueDate: date('due_date'),
    /**
     * What the bill refers to. A consignment settlement names the month or the
     * statement; a purchase names a PO. The two are different transactions and
     * booking one as the other understates what an owner is still owed for.
     */
    referenceNumber: text('reference_number'),
    notes: text('notes'),
    subTotal: doublePrecision('sub_total').notNull().default(0),
    total: doublePrecision('total').notNull().default(0),
    /** Nil means settled. This is the "have we paid?" answer. */
    balance: doublePrecision('balance').notNull().default(0),
    currencyCode: text('currency_code'),
    /** Line items as Zoho returns them — some owners bill per wine, some a lump */
    lineItems: jsonb('line_items'),
    lastSyncAt: timestamp('last_sync_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    index('zoho_bills_vendor_idx').on(table.vendorName),
    index('zoho_bills_date_idx').on(table.billDate),
    index('zoho_bills_status_idx').on(table.status),
  ],
);

export type ZohoBillRow = typeof zohoBills.$inferSelect;

/**
 * A distributor's code, tied to a wine of ours
 *
 * The join the data cannot make on its own. Only Crurated issue W codes, which
 * City Drinks hold and our warehouse can translate; for every other owner the
 * code the distributor holds is one they invented, and no table of ours has
 * ever contained it.
 *
 * The one field both sides share is the wine's name, so a link is proposed
 * from that and confirmed by a person — and then never asked again. Confirmed
 * rather than inferred because a wrong link settles money against the wrong
 * bottle, and because names alone have already been shown to match confidently
 * and wrongly on this data.
 */
export const consCodeLinks = pgTable(
  'cons_code_links',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    outletId: uuid('outlet_id')
      .references(() => consOutlets.id, { onDelete: 'cascade' })
      .notNull(),
    /** Their code for it — City Drinks' CDR… */
    outletCode: text('outlet_code').notNull(),
    /** Ours */
    lwin18: text('lwin18').notNull(),
    /** Both names as they stood when linked, so a bad link can be recognised */
    outletProductName: text('outlet_product_name'),
    ourProductName: text('our_product_name'),
    /** How it was arrived at: `suggested` then confirmed, or entered by hand */
    source: text('source').notNull().default('confirmed'),
    confirmedBy: uuid('confirmed_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cons_code_links_outlet_code_unique').on(
      table.outletId,
      table.outletCode,
    ),
    index('cons_code_links_lwin18_idx').on(table.lwin18),
  ],
);

export type ConsCodeLink = typeof consCodeLinks.$inferSelect;

/**
 * Team Tasks — the team's shared to-do list
 *
 * A job (`team_tasks`) is one line on the list; it is split into parts, one
 * per person, each ticked off by its owner. A job closes only on a second,
 * confirming click once every part is done, and can be reopened. Slack
 * (#tasks) is told when a job opens or closes; the list itself lives here.
 */
export const teamTaskAreas = pgTable('team_task_areas', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  position: integer('position').notNull().default(0),
  ...timestamps,
});

export const teamTasks = pgTable(
  'team_tasks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    title: text('title').notNull(),
    areaId: uuid('area_id')
      .references(() => teamTaskAreas.id, { onDelete: 'restrict' })
      .notNull(),
    /** 'client' | 'distributor', or null for internal work */
    forTag: text('for_tag'),
    urgent: boolean('urgent').notNull().default(false),
    /** Who the job is waiting on before it can start; null when active */
    waitingOn: text('waiting_on'),
    /**
     * When to chase whoever the job waits on. Until then the job is on hold
     * and never overdue; from then it counts as overdue until the go-ahead or
     * a new date.
     */
    waitingUntil: date('waiting_until', { mode: 'string' }),
    /** 'weekly' | 'monthly': closing the job creates the next one */
    repeat: text('repeat'),
    /** 'open' | 'closed' | 'cancelled' */
    status: text('status').notNull().default('open'),
    closedAt: timestamp('closed_at', { mode: 'date' }),
    closedBy: uuid('closed_by').references(() => users.id, { onDelete: 'set null' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    /** An Index page the job is about, e.g. /platform/admin/private-orders/<id> */
    linkUrl: text('link_url'),
    /** How that link reads, e.g. PCO-2026-00060 */
    linkLabel: text('link_label'),
    /** A partner who can see this job and tick their own parts in their portal */
    partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('team_tasks_status_idx').on(table.status),
    index('team_tasks_area_idx').on(table.areaId),
  ],
);

export const teamTaskParts = pgTable(
  'team_task_parts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .references(() => teamTasks.id, { onDelete: 'cascade' })
      .notNull(),
    ownerId: uuid('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    what: text('what').notNull(),
    due: date('due', { mode: 'string' }),
    done: boolean('done').notNull().default(false),
    doneAt: timestamp('done_at', { mode: 'date' }),
    doneBy: uuid('done_by').references(() => users.id, { onDelete: 'set null' }),
    /** Another part of the same job that must finish first */
    waitsForPartId: uuid('waits_for_part_id'),
    /** Set once the overdue alert has been posted, so it posts only once */
    overdueNotifiedAt: timestamp('overdue_notified_at', { mode: 'date' }),
    position: integer('position').notNull().default(0),
    ...timestamps,
  },
  (table) => [
    index('team_task_parts_task_idx').on(table.taskId),
    index('team_task_parts_owner_idx').on(table.ownerId),
  ],
);

export const teamTaskNotes = pgTable(
  'team_task_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .references(() => teamTasks.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    body: text('body').notNull(),
    ...timestamps,
  },
  (table) => [index('team_task_notes_task_idx').on(table.taskId)],
);

/**
 * A file attached to a job — a quote, a photo, an invoice, a supplier's sheet
 *
 * The file itself lives in Vercel Blob, uploaded straight from the browser;
 * this row says which job it belongs to and who added it.
 */
export const teamTaskAttachments = pgTable(
  'team_task_attachments',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .references(() => teamTasks.id, { onDelete: 'cascade' })
      .notNull(),
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type'),
    fileSize: integer('file_size'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('team_task_attachments_task_idx').on(table.taskId)],
);

/** What happened to a job and who did it, shown as its history */
export const teamTaskEvents = pgTable(
  'team_task_events',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    taskId: uuid('task_id')
      .references(() => teamTasks.id, { onDelete: 'cascade' })
      .notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    text: text('text').notNull(),
    ...timestamps,
  },
  (table) => [index('team_task_events_task_idx').on(table.taskId)],
);

/**
 * One problem an ops check found, and the Team Tasks part that tracks it
 *
 * Each check (a PCO with no CD SKU, a shipment past its ETA) keeps one job
 * open while it finds anything; each record it finds is a part on that job.
 * This row ties the record to its part, so the next run adds nothing twice and
 * ticks the part itself once the record is put right. Kept apart from the task
 * tables so a missed migration stops only the checks, never the task list.
 */
export const opsCheckItems = pgTable(
  'ops_check_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Which check found it, e.g. pco_no_cd_sku */
    checkKey: text('check_key').notNull(),
    /** The record it is about: a PCO, shipment or release id */
    recordKey: text('record_key').notNull(),
    taskId: uuid('task_id').references(() => teamTasks.id, { onDelete: 'set null' }),
    partId: uuid('part_id').references(() => teamTaskParts.id, { onDelete: 'set null' }),
    /** When the check stopped finding it; null while the problem stands */
    clearedAt: timestamp('cleared_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [uniqueIndex('ops_check_items_check_record_idx').on(table.checkKey, table.recordKey)],
);

/**
 * What the nightly stock checker found for a person to decide on
 *
 * One row per problem (check + record), kept across runs: `open` while it
 * stands, `dismissed` with a reason until the row's fingerprint changes, and
 * `resolved` once a run no longer finds it. Read only after checking the
 * table exists, so a migration that did not run cannot break Stock Explorer.
 */
export const stockCheckFindings = pgTable(
  'stock_check_findings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** Which check found it, e.g. pack-vs-lwin */
    checkKey: text('check_key').notNull(),
    /** The record it is about: a stock row, a wine, a shipment */
    recordKey: text('record_key').notNull(),
    /** identity | pack | owner | price | boe | repack */
    checkGroup: text('check_group').notNull(),
    /** red | amber | info */
    severity: text('severity').notNull(),
    /** No foreign key: a merged-away row is deleted, the finding outlives it */
    stockId: uuid('stock_id'),
    title: text('title').notNull(),
    what: text('what').notNull(),
    advice: text('advice'),
    actions: jsonb('actions').$type<unknown[]>(),
    context: jsonb('context').$type<Record<string, unknown>>(),
    /** open | dismissed | resolved */
    status: text('status').notNull().default('open'),
    reason: text('reason'),
    dismissedBy: uuid('dismissed_by').references(() => users.id, { onDelete: 'set null' }),
    dismissedAt: timestamp('dismissed_at', { mode: 'date' }),
    rowFingerprint: text('row_fingerprint'),
    firstSeen: timestamp('first_seen', { mode: 'date' }).notNull().defaultNow(),
    lastSeen: timestamp('last_seen', { mode: 'date' }).notNull().defaultNow(),
    resolvedAt: timestamp('resolved_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('stock_check_findings_check_record_idx').on(table.checkKey, table.recordKey),
    index('stock_check_findings_status_idx').on(table.status),
  ],
);

/**
 * Every change the stock checker made on its own, or would have made in
 * shadow mode, with the value before and after so each can be undone
 */
export const stockCheckFixes = pgTable(
  'stock_check_fixes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    runId: uuid('run_id').notNull(),
    checkKey: text('check_key').notNull(),
    checkGroup: text('check_group').notNull(),
    /** wms_stock | products */
    targetTable: text('target_table').notNull(),
    targetId: uuid('target_id').notNull(),
    stockId: uuid('stock_id'),
    /** The one field written; see StockCheckFixField */
    field: text('field').notNull(),
    before: text('before'),
    after: text('after'),
    what: text('what').notNull(),
    /** Recorded as "would fix" only: shadow mode, or the run's cap held */
    shadow: boolean('shadow').notNull().default(false),
    appliedAt: timestamp('applied_at', { mode: 'date' }),
    /** Why a fix due to apply did not (the value had changed, a clash) */
    skippedReason: text('skipped_reason'),
    undoneAt: timestamp('undone_at', { mode: 'date' }),
    undoneBy: uuid('undone_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('stock_check_fixes_run_idx').on(table.runId),
    index('stock_check_fixes_created_idx').on(table.createdAt),
  ],
);

/**
 * A team member's Slack member ID, so #tasks posts can @mention them.
 * Kept apart from `users` so a missed migration cannot break every user read.
 */
export const teamTaskPeople = pgTable('team_task_people', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  slackMemberId: text('slack_member_id'),
  ...timestamps,
});

export type TeamTask = typeof teamTasks.$inferSelect;
export type TeamTaskPart = typeof teamTaskParts.$inferSelect;


/* -------------------------------------------------------------------------- */
/*                     Private Cellar onboarding                              */
/* -------------------------------------------------------------------------- */

/**
 * A person's application to become a Private Cellar member
 *
 * One per user. Created on their first visit to the application, so steps can
 * be saved and finished later; the collector partner is only created when it
 * is submitted, so an abandoned form leaves nothing behind but this row.
 *
 * `status`: draft → submitted → approved | declined. Invited members are
 * approved on submit.
 */
export const cellarApplications = pgTable(
  'cellar_applications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    /** Set on submit — the collector this application became */
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    status: text('status').notNull().default('draft'),
    /** The step to resume at: about | identity | wine | membership */
    step: text('step').notNull().default('about'),
    fullName: text('full_name'),
    phone: text('phone'),
    deliveryAddress: text('delivery_address'),
    eidNumber: text('eid_number'),
    eidExpiry: date('eid_expiry'),
    termsVersion: text('terms_version'),
    termsAcceptedAt: timestamp('terms_accepted_at', { mode: 'date' }),
    inviteId: uuid('invite_id'),
    /** An existing partner whose NAME matched — flagged, never linked */
    duplicateOfPartnerId: uuid('duplicate_of_partner_id').references(
      () => partners.id,
      { onDelete: 'set null' },
    ),
    submittedAt: timestamp('submitted_at', { mode: 'date' }),
    decidedAt: timestamp('decided_at', { mode: 'date' }),
    decidedBy: uuid('decided_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    declineReason: text('decline_reason'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cellar_applications_user_idx').on(table.userId),
    index('cellar_applications_status_idx').on(table.status),
  ],
);

/**
 * Where a member's wine is, and our progress bringing it in
 *
 * One row per source ticked on the application (several are normal). Details
 * are optional — a cellar that cannot export a stock list must not stop anyone
 * joining; we get the detail from the holder ourselves.
 *
 * `source`: uae_in_bond | lcb | uk_eu_cellar | with_cc | starting_fresh
 * `stage`: requested → in_progress → arriving_uk → shipping_uae → in_cellar, or closed
 */
/**
 * Where members pay C&C: the bank details shown on every reserved purchase
 *
 * One row (id 'house'). Kept apart from the rate card on purpose — every rate
 * read selects the whole card, so a column added there that a deploy failed to
 * migrate would break them all; this table is only ever read behind a guard.
 */
export const cellarPaymentSettings = pgTable('cellar_payment_settings', {
  id: text('id').primaryKey().default('house'),
  details: jsonb('details')
    .$type<{
      accountName?: string;
      bankName?: string;
      iban?: string;
      swiftBic?: string;
      accountNumber?: string;
      currency?: string;
      note?: string;
      /**
       * A second account in dirhams (Oct 2026). The fields above are the
       * dollar account; members paying an AED invoice are shown this one.
       */
      aed?: {
        accountName?: string;
        bankName?: string;
        iban?: string;
        swiftBic?: string;
        accountNumber?: string;
      };
    }>()
    .notNull(),
  updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
  ...timestamps,
});

/**
 * What our UK bond costs us, by the date LCB's prices took effect
 *
 * Wine is charged by where it is held (Kevin, 19 October 2026): at LCB, under
 * these UK rates; in the UAE, under the membership. Each row is LCB's own
 * price at cost, in GBP; members pay cost plus LCB_RECHARGE_MARKUP. When LCB
 * raises a price a new row is added from the date it applies, so a charge
 * for an earlier month is always worked out at the price of that month.
 *
 * Its own table, read behind a guard, so a missed migration only leaves the
 * UK figures blank.
 */
export const cellarUkRates = pgTable('cellar_uk_rates', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** The first day these prices apply */
  effectiveFrom: timestamp('effective_from', { mode: 'date' }).notNull(),
  /** Storage per case unit per month (a 12 × 75cl case; a case of six is half) */
  storagePerUnitMonthGbp: doublePrecision('storage_per_unit_month_gbp').notNull().default(0),
  /** Receiving a case into our account */
  receivePerCaseGbp: doublePrecision('receive_per_case_gbp').notNull().default(0),
  /** Picking a case out for dispatch */
  handlingOutPerCaseGbp: doublePrecision('handling_out_per_case_gbp').notNull().default(0),
  /** Export paperwork for one consignment leaving bond */
  exportDocsPerMoveGbp: doublePrecision('export_docs_per_move_gbp').notNull().default(0),
  notes: text('notes'),
  createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
  ...timestamps,
});

/**
 * Whose wine each LCB rotation is
 *
 * LCB's stock report lists rotations — one per receipt into C&C's account —
 * and says nothing about which client they belong to. That is recorded here,
 * once per rotation, and applies to every report imported afterwards. A
 * rotation with no partner and not marked as house stock is unassigned and
 * waits for the team.
 */
export const cellarUkRotations = pgTable('cellar_uk_rotations', {
  rotation: text('rotation').primaryKey(),
  partnerId: uuid('partner_id').references(() => partners.id, { onDelete: 'set null' }),
  /** C&C's own trading stock, which no member sees */
  isHouse: boolean('is_house').notNull().default(false),
  assignedBy: uuid('assigned_by').references(() => users.id, { onDelete: 'set null' }),
  assignedAt: timestamp('assigned_at', { mode: 'date' }),
  ...timestamps,
});

/**
 * What C&C's LCB Burton account holds, as LCB last reported it
 *
 * A snapshot, replaced in full by each import of LCB's Rotation Stock report:
 * LCB runs the bond, so its report is the record and this mirrors it. Kept
 * apart from wms_stock, which is the UAE warehouse — picking, the catalogue
 * and storage billing never see these rows.
 */
export const cellarUkHoldings = pgTable(
  'cellar_uk_holdings',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    rotation: text('rotation').notNull(),
    line: integer('line').notNull().default(0),
    /** LCB's product code, which C&C sets as the dashed LWIN18 */
    lwin18: text('lwin18').notNull(),
    brand: text('brand'),
    description: text('description'),
    vintage: integer('vintage'),
    bottlesPerCase: integer('bottles_per_case'),
    bottleSizeLitres: doublePrecision('bottle_size_litres'),
    cases: integer('cases').notNull().default(0),
    singles: integer('singles').notNull().default(0),
    totalBottles: integer('total_bottles').notNull().default(0),
    packaging: text('packaging'),
    receivedAt: timestamp('received_at', { mode: 'date' }),
    /** Who sent it in, from the by-supplier report: where the member's wine came from */
    supplierName: text('supplier_name'),
    /** LCB's note on the rotation: "Damaged case, crushed on left side" */
    rotationNotes: text('rotation_notes'),
    /** The value LCB holds the line at, in GBP: what the sender declared, usually what was paid */
    gbpValue: doublePrecision('gbp_value'),
    importedBy: uuid('imported_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('cellar_uk_holdings_rotation_idx').on(table.rotation)],
);

/**
 * A private client's fixed reference, PC-1001 upwards
 *
 * Quoted to the merchant or bond sending wine to LCB, so the rotation it
 * arrives as can be traced back to the member. Issued from the
 * partner_client_code_seq sequence and never changed. Its own table, read
 * behind a guard, so a migration that has not run cannot break partners.
 */
export const partnerClientCodes = pgTable('partner_client_codes', {
  partnerId: uuid('partner_id')
    .primaryKey()
    .references(() => partners.id, { onDelete: 'cascade' }),
  code: text('code').notNull().unique(),
  createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
});

/**
 * A member's request to bring wine from LCB Burton to the UAE warehouse
 *
 * Status is text, like intake stages, so a new step never waits on an enum
 * migration: submitted → quoted → accepted → shipping, or withdrawn /
 * cancelled. "Arrived" is not stored; it is read from the linked shipment,
 * which receiving marks delivered when the wine is in the member's cellar.
 *
 * The quote is kept itemised for the team and shown to the member as one
 * total, the same rule as deliveries.
 */
export const cellarUkMoves = pgTable(
  'cellar_uk_moves',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    moveNumber: text('move_number').notNull().unique(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('submitted'),
    memberNotes: text('member_notes'),
    /** Written for the member to read */
    adminNotes: text('admin_notes'),
    freightUsd: doublePrecision('freight_usd'),
    lcbChargesUsd: doublePrecision('lcb_charges_usd'),
    otherUsd: doublePrecision('other_usd'),
    otherLabel: text('other_label'),
    totalUsd: doublePrecision('total_usd'),
    quotedAt: timestamp('quoted_at', { mode: 'date' }),
    quotedBy: uuid('quoted_by').references(() => users.id, { onDelete: 'set null' }),
    acceptedAt: timestamp('accepted_at', { mode: 'date' }),
    shipmentId: uuid('shipment_id').references(() => logisticsShipments.id, {
      onDelete: 'set null',
    }),
    shippedAt: timestamp('shipped_at', { mode: 'date' }),
    closedAt: timestamp('closed_at', { mode: 'date' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('cellar_uk_moves_partner_idx').on(table.partnerId)],
);

/**
 * The LCB lines on a move, copied at request time
 *
 * Keyed by rotation and line, which survive each LCB import; the holdings
 * snapshot's own ids do not. A move takes whole lines, which is how Vision
 * picks an export order.
 */
export const cellarUkMoveItems = pgTable(
  'cellar_uk_move_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    moveId: uuid('move_id')
      .references(() => cellarUkMoves.id, { onDelete: 'cascade' })
      .notNull(),
    rotation: text('rotation').notNull(),
    line: integer('line').notNull().default(0),
    lwin18: text('lwin18').notNull(),
    name: text('name').notNull(),
    vintage: integer('vintage'),
    bottlesPerCase: integer('bottles_per_case'),
    bottleSizeLitres: doublePrecision('bottle_size_litres'),
    cases: integer('cases').notNull().default(0),
    singles: integer('singles').notNull().default(0),
    totalBottles: integer('total_bottles').notNull().default(0),
    ...timestamps,
  },
  (table) => [index('cellar_uk_move_items_move_idx').on(table.moveId)],
);

export const cellarIntakes = pgTable(
  'cellar_intakes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    applicationId: uuid('application_id').references(
      () => cellarApplications.id,
      { onDelete: 'cascade' },
    ),
    /** Null until the application is submitted and the collector exists */
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'cascade',
    }),
    source: text('source').notNull(),
    holderName: text('holder_name'),
    holderAccountRef: text('holder_account_ref'),
    approxCases: integer('approx_cases'),
    note: text('note'),
    /** For building a cellar from UAE stock: what they like to drink */
    tastes: text('tastes'),
    stage: text('stage').notNull().default('requested'),
    /** uk_bond | forwarder | uae; null = implied by source (see intakeRouteOf) */
    route: text('route'),
    shipmentId: uuid('shipment_id'),
    ...timestamps,
  },
  (table) => [
    index('cellar_intakes_partner_idx').on(table.partnerId),
    index('cellar_intakes_application_idx').on(table.applicationId),
  ],
);

/** A file a member attached about their wine — stored encrypted */
export const cellarIntakeFiles = pgTable(
  'cellar_intake_files',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    intakeId: uuid('intake_id')
      .references(() => cellarIntakes.id, { onDelete: 'cascade' })
      .notNull(),
    fileUrl: text('file_url').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type'),
    fileSize: integer('file_size'),
    uploadedBy: uuid('uploaded_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [index('cellar_intake_files_intake_idx').on(table.intakeId)],
);

/**
 * A member's paid membership, billed through Zoho Billing
 *
 * Signing up costs nothing; this becomes `active` on the member's first action
 * (a transfer in, a purchase, a release, an offer), which is when billing
 * starts.
 *
 * `status`: not_activated | pending_payment | active | past_due | cancelled
 */
export const cellarMemberships = pgTable(
  'cellar_memberships',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull().default('not_activated'),
    zohoCustomerId: text('zoho_customer_id'),
    zohoSubscriptionId: text('zoho_subscription_id'),
    zohoHostedPageId: text('zoho_hosted_page_id'),
    activatedAt: timestamp('activated_at', { mode: 'date' }),
    /** The action that triggered activation, e.g. "release" */
    activatedBy: text('activated_by'),
    cardLast4: text('card_last4'),
    nextBillingAt: timestamp('next_billing_at', { mode: 'date' }),
    cancelledAt: timestamp('cancelled_at', { mode: 'date' }),
    /** "2026-10" — the last month whose extra cases were pushed to Zoho */
    lastExtraCasesPushedFor: text('last_extra_cases_pushed_for'),
    ...timestamps,
  },
  (table) => [uniqueIndex('cellar_memberships_partner_idx').on(table.partnerId)],
);

/**
 * An invitation to join Private Cellar, sent by C&C
 *
 * The account and the collector are created when the invite is sent, already
 * approved, so the member's sign-in finds an existing account and the shared
 * sign-in code never has to know invites exist. Only a hash of the token is
 * stored.
 *
 * `status`: sent | accepted | revoked | expired
 */
export const cellarInvites = pgTable(
  'cellar_invites',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    phone: text('phone'),
    tokenHash: text('token_hash').notNull(),
    status: text('status').notNull().default('sent'),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    partnerId: uuid('partner_id').references(() => partners.id, {
      onDelete: 'set null',
    }),
    invitedBy: uuid('invited_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
    lastSentAt: timestamp('last_sent_at', { mode: 'date' }),
    acceptedAt: timestamp('accepted_at', { mode: 'date' }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cellar_invites_token_idx').on(table.tokenHash),
    index('cellar_invites_email_idx').on(table.email),
  ],
);

export type CellarApplication = typeof cellarApplications.$inferSelect;
export type CellarIntake = typeof cellarIntakes.$inferSelect;
export type CellarMembership = typeof cellarMemberships.$inferSelect;
export type CellarInvite = typeof cellarInvites.$inferSelect;

/**
 * A wine a member has asked us to find
 *
 * Collectors ask for things that are not on the list: a missing vintage, a
 * magnum, a producer we do not carry. The request and our single answer to it
 * live on one row, because a request gets one offer at a time — a second offer
 * replaces the first rather than sitting beside it.
 */
export const cellarSourcingRequests = pgTable(
  'cellar_sourcing_requests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** SRC-2026-0001 */
    requestNumber: text('request_number').notNull().unique(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    /** The LWIN the member picked, when they found it in the wine list */
    lwin: text('lwin'),
    wineName: text('wine_name').notNull(),
    /** Free text: "2010 or 2016", "any recent" */
    vintages: text('vintages'),
    bottles: integer('bottles').notNull(),
    /** "75cl", "Magnum" … */
    format: text('format'),
    budgetPerBottleUsd: doublePrecision('budget_per_bottle_usd'),
    /** 'uae' | 'uk' — where the member wants it held */
    holdAt: text('hold_at').notNull().default('uae'),
    notes: text('notes'),
    /**
     * requested | searching | offer_sent | accepted | declined | withdrawn |
     * closed
     */
    status: text('status').notNull().default('requested'),
    /** What we tell the member when we close it or while we look */
    staffNote: text('staff_note'),
    offerLwin18: text('offer_lwin18'),
    offerWineName: text('offer_wine_name'),
    offerVintage: integer('offer_vintage'),
    offerCaseConfig: integer('offer_case_config'),
    offerCases: integer('offer_cases'),
    offerPricePerBottleUsd: doublePrecision('offer_price_per_bottle_usd'),
    offerHoldAt: text('offer_hold_at'),
    offerValidUntil: timestamp('offer_valid_until', { mode: 'date' }),
    offerNote: text('offer_note'),
    /** Held in our UAE warehouse now, so accepting reserves it at once */
    offerFromStock: boolean('offer_from_stock').notNull().default(false),
    offeredAt: timestamp('offered_at', { mode: 'date' }),
    offeredBy: uuid('offered_by').references(() => users.id, { onDelete: 'set null' }),
    respondedAt: timestamp('responded_at', { mode: 'date' }),
    purchaseId: uuid('purchase_id'),
    taskId: uuid('task_id'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [
    index('cellar_sourcing_requests_partner_idx').on(table.partnerId),
    index('cellar_sourcing_requests_status_idx').on(table.status),
  ],
);

/**
 * A wine offered to members before anyone else: allocations, en primeur
 *
 * Demand first, then allocation. Members say how much they would like; the
 * team shares out what there is; each member confirms their share.
 */
export const cellarAllocations = pgTable(
  'cellar_allocations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    lwin18: text('lwin18'),
    wineName: text('wine_name').notNull(),
    producer: text('producer'),
    vintage: integer('vintage'),
    /** "75cl", "Magnum" … */
    format: text('format'),
    caseConfig: integer('case_config').notNull().default(6),
    pricePerBottleUsd: doublePrecision('price_per_bottle_usd').notNull(),
    totalCases: integer('total_cases').notNull(),
    maxCasesPerMember: integer('max_cases_per_member'),
    closesAt: timestamp('closes_at', { mode: 'date' }),
    /** "En primeur, shipping spring 2028" */
    deliveryNote: text('delivery_note'),
    description: text('description'),
    /** 'uae' | 'uk' */
    holdAt: text('hold_at').notNull().default('uae'),
    /** Held in our UAE warehouse now, so confirming reserves it at once */
    fromStock: boolean('from_stock').notNull().default(false),
    /** open | closed */
    status: text('status').notNull().default('open'),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('cellar_allocations_status_idx').on(table.status)],
);

/** One member's interest in an allocation, and what they were given */
export const cellarAllocationInterests = pgTable(
  'cellar_allocation_interests',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    allocationId: uuid('allocation_id')
      .references(() => cellarAllocations.id, { onDelete: 'cascade' })
      .notNull(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    casesRequested: integer('cases_requested').notNull(),
    casesAllocated: integer('cases_allocated'),
    /** interested | allocated | confirmed | declined | withdrawn */
    status: text('status').notNull().default('interested'),
    respondedAt: timestamp('responded_at', { mode: 'date' }),
    purchaseId: uuid('purchase_id'),
    taskId: uuid('task_id'),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cellar_allocation_interests_member_idx').on(
      table.allocationId,
      table.partnerId,
    ),
  ],
);

/**
 * People a member has given access to their private cellar
 *
 * A spouse or a PA. The holder invites them by email with a role: a viewer
 * sees the cellar and can commit to nothing; a manager can also request
 * deliveries, buy and offer wine for sale, but never invite others, touch the
 * holder's identity documents or their membership.
 *
 * The role lives here and not on partner_members.role, because that column
 * already defaults to 'member' for holders the team linked by hand: reading
 * it as a delegate role would demote every one of them. A user is a delegate
 * if and only if they have a row here. Acceptance also adds a partner_members
 * row, so the existing resolution finds the cellar; revoking removes it.
 */
export const cellarAccessGrants = pgTable(
  'cellar_access_grants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    partnerId: uuid('partner_id')
      .references(() => partners.id, { onDelete: 'cascade' })
      .notNull(),
    email: text('email').notNull(),
    name: text('name').notNull(),
    /** viewer | manager */
    role: text('role').notNull(),
    /** invited | active | revoked */
    status: text('status').notNull().default('invited'),
    tokenHash: text('token_hash').notNull(),
    userId: uuid('user_id').references(() => users.id, {
      onDelete: 'set null',
    }),
    invitedBy: uuid('invited_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    expiresAt: timestamp('expires_at', { mode: 'date' }).notNull(),
    acceptedAt: timestamp('accepted_at', { mode: 'date' }),
    /*
      Whether accepting is what approved this login. If so, revoking access
      puts the login back to pending, so a former delegate does not keep an
      approved private-client account they were only given for this cellar.
    */
    approvedOnAccept: boolean('approved_on_accept').notNull().default(false),
    revokedAt: timestamp('revoked_at', { mode: 'date' }),
    revokedBy: uuid('revoked_by').references(() => users.id, {
      onDelete: 'set null',
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex('cellar_access_grants_token_idx').on(table.tokenHash),
    index('cellar_access_grants_partner_idx').on(table.partnerId),
    index('cellar_access_grants_user_idx').on(table.userId),
  ],
);

export type CellarAccessGrant = typeof cellarAccessGrants.$inferSelect;

/**
 * Wine Labs answers, one row per wine and vintage (LWIN11)
 *
 * Every screen that wants a Wine Labs fact reads it here, so a credit is
 * spent once per wine rather than once per page view. Nothing here is ever
 * copied onto our own records: the match is a suggestion for staff to confirm
 * and the price is retail, duty-paid, in USD, never our in-bond price.
 */
export const winelabsWines = pgTable('winelabs_wines', {
  lwin11: text('lwin11').primaryKey(),
  ourLwin7: text('our_lwin7').notNull(),
  ourName: text('our_name').notNull(),
  /** agrees | different | not_found | internal_known | error */
  matchStatus: text('match_status').notNull(),
  wlLwin7: text('wl_lwin7'),
  wlLwin: text('wl_lwin'),
  wlId: text('wl_id'),
  wlDisplayName: text('wl_display_name'),
  info: jsonb('info').$type<Record<string, unknown>>(),
  drinkFrom: integer('drink_from'),
  drinkTo: integer('drink_to'),
  infoFetchedAt: timestamp('info_fetched_at', { mode: 'date' }),
  price: jsonb('price').$type<Record<string, unknown>>(),
  priceMedianUsd: doublePrecision('price_median_usd'),
  priceCount: integer('price_count'),
  priceFetchedAt: timestamp('price_fetched_at', { mode: 'date' }),
  matchedAt: timestamp('matched_at', { mode: 'date' }).notNull().defaultNow(),
  /** A person's call on a disagreement: ours_right | change (our code should become wl_lwin7) */
  review: text('review'),
  reviewedBy: text('reviewed_by'),
  reviewedAt: timestamp('reviewed_at', { mode: 'date' }),
  ...timestamps,
});

export type WinelabsWine = typeof winelabsWines.$inferSelect;

/**
 * Each Wine Labs call and the credits it cost, so a month's spend can be
 * shown and capped
 */
export const winelabsCalls = pgTable(
  'winelabs_calls',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    endpoint: text('endpoint').notNull(),
    credits: integer('credits').notNull(),
    status: integer('status').notNull(),
    error: text('error'),
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('winelabs_calls_created_at_idx').on(table.createdAt)],
);

/**
 * London in-bond market for a 75cl bottle of each wine and vintage we hold,
 * from the exchanges Wine Labs reads (Bordeaux Index, BBX and others; not
 * Liv-ex), in USD per bottle
 *
 * A snapshot, refreshed a batch at a time, so screens read it without
 * spending credits. A London price is a check on ours, never a price we set:
 * our UAE in-bond price carries freight to Dubai that London's does not.
 */
export const winelabsMarket = pgTable(
  'winelabs_market',
  {
  lwin11: text('lwin11').notNull(),
  lwin7: text('lwin7').notNull(),
  vintage: text('vintage').notNull(),
  /** Bottle size in ml, as the exchanges write it: '750', '1500', '3000' */
  format: text('format').notNull().default('750'),
  /** priced | unlisted | checking */
  status: text('status').notNull(),
  bidUsd: doublePrecision('bid_usd'),
  askUsd: doublePrecision('ask_usd'),
  lastUsd: doublePrecision('last_usd'),
  lastTradedAt: timestamp('last_traded_at', { mode: 'date' }),
  bids: integer('bids').notNull().default(0),
  asks: integer('asks').notNull().default(0),
  trades: integer('trades').notNull().default(0),
  venues: text('venues').array().notNull().default(sql`'{}'::text[]`),
  checkedAt: timestamp('checked_at', { mode: 'date' }).notNull().defaultNow(),
  /** When the trades were last asked for; they move slower than the order book */
  tradesCheckedAt: timestamp('trades_checked_at', { mode: 'date' }),
  },
  (table) => [primaryKey({ columns: [table.lwin11, table.format] })],
);

export type WinelabsMarket = typeof winelabsMarket.$inferSelect;

/**
 * The in-bond market split by venue and country, per wine, vintage and bottle
 * size, as the by-venue view last fetched it
 *
 * That view asks the order book and the trades for every wine (about 30
 * credits each), so its answer is kept for 7 days and served from here unless
 * someone asks for a refresh.
 */
export const winelabsVenueCache = pgTable(
  'winelabs_venue_cache',
  {
    lwin11: text('lwin11').notNull(),
    /** Bottle size in ml, as the exchanges write it: '750', '1500' */
    format: text('format').notNull(),
    result: jsonb('result').$type<Record<string, unknown>>().notNull(),
    fetchedAt: timestamp('fetched_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.lwin11, table.format] })],
);

/**
 * Bottles taken out of stock by hand, and why (Index 3.0)
 *
 * One row beside each "take out of stock" movement: samples, marketing,
 * breakage, loss, collected by the owner, sold outside Zoho. The movement
 * moves the stock; this says where it went and how the owner is settled, so
 * the bottles show on their statement instead of vanishing from it.
 */
export const wmsStockOutflows = pgTable(
  'wms_stock_outflows',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    movementId: uuid('movement_id').notNull(),
    stockId: uuid('stock_id').notNull(),
    ownerId: uuid('owner_id').notNull(),
    lwin18: text('lwin18').notNull(),
    productName: text('product_name').notNull(),
    bottles: integer('bottles').notNull(),
    /** One of STOCK_OUT_REASONS */
    reason: text('reason').notNull(),
    /** cc_landed | owner_reimbursed | price | not_a_sale | write_off */
    settlement: text('settlement').notNull(),
    recipient: text('recipient'),
    note: text('note'),
    unitPriceUsd: doublePrecision('unit_price_usd'),
    reference: text('reference'),
    /** Entered after the fact, from the "gone but still showing" clean-up */
    backdated: boolean('backdated').notNull().default(false),
    performedBy: uuid('performed_by').notNull(),
    performedAt: timestamp('performed_at', { mode: 'date' }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('wms_stock_outflows_owner_idx').on(table.ownerId, table.performedAt)],
);

export type WmsStockOutflow = typeof wmsStockOutflows.$inferSelect;

/**
 * Zoho invoice lines (Index 3.0)
 *
 * Each line of a synced invoice, with the sales order line it was raised
 * from, so a bottle that left the warehouse can be tied to the line it was
 * billed on. Filled by the invoice sync for invoices that are new or changed.
 */
export const zohoInvoiceLineItems = pgTable(
  'zoho_invoice_line_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    zohoInvoiceId: text('zoho_invoice_id').notNull(),
    invoiceNumber: text('invoice_number').notNull(),
    zohoLineItemId: text('zoho_line_item_id'),
    lineOrder: integer('line_order').notNull(),
    /** Header rows (CONSIGNMENT_MIX owner headings) come back as lines too */
    itemType: text('item_type'),
    zohoItemId: text('zoho_item_id'),
    sku: text('sku'),
    name: text('name').notNull(),
    quantity: doublePrecision('quantity').notNull(),
    unit: text('unit'),
    rate: doublePrecision('rate').notNull(),
    itemTotal: doublePrecision('item_total'),
    zohoSalesorderId: text('zoho_salesorder_id'),
    zohoSalesorderItemId: text('zoho_salesorder_item_id'),
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('zoho_invoice_line_items_invoice_idx').on(table.zohoInvoiceId),
    index('zoho_invoice_line_items_sku_idx').on(table.sku),
  ],
);

/** Which version of each Zoho invoice's lines has been read */
export const zohoInvoiceLineSync = pgTable('zoho_invoice_line_sync', {
  zohoInvoiceId: text('zoho_invoice_id').primaryKey(),
  lastModified: text('last_modified'),
  zohoSalesorderId: text('zoho_salesorder_id'),
  zohoSalesorderNumber: text('zoho_salesorder_number'),
  syncedAt: timestamp('synced_at', { mode: 'date' }).notNull().defaultNow(),
});

/**
 * What's New: an update to the platform, written for members
 *
 * Drafted by the AI from a release's changelog items (sourceRef = the commit
 * hash, so a release read twice never drafts twice), and only shown to
 * members once someone presses Publish. Audiences use account kinds:
 * `collector` is the Private Cellar, `wine_partner` the trade portal.
 */
export const productUpdates = pgTable(
  'product_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    type: text('type').$type<'feature' | 'improvement' | 'fix'>().notNull(),
    audiences: text('audiences')
      .array()
      .$type<('collector' | 'wine_partner')[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    title: text('title').notNull(),
    body: text('body').notNull().default(''),
    /** A member screen the update points to, from the allowed list only */
    linkPath: text('link_path'),
    status: text('status')
      .$type<'draft' | 'published' | 'skipped'>()
      .notNull()
      .default('draft'),
    publishedAt: timestamp('published_at', { mode: 'date' }),
    releaseVersion: text('release_version'),
    sourceRef: text('source_ref').unique(),
    /** The changelog line and staff notes the draft was written from */
    sourceText: text('source_text'),
    /** Why the AI judged it internal, for items it skipped */
    skippedReason: text('skipped_reason'),
    createdBy: uuid('created_by'),
    ...timestamps,
  },
  (table) => [index('product_updates_status_idx').on(table.status, table.publishedAt)],
).enableRLS();

export type ProductUpdate = typeof productUpdates.$inferSelect;

/**
 * Private Cellar member emails, one row per email per recipient
 *
 * An event queues a row; the member-emails cron sends it when it is due, in
 * the mode the switch is set to: off (nothing sent, the row is marked
 * suppressed), shadow (sent to the team inbox, marked shadowed) or live (sent
 * to the member). The unique dedupe key means an event seen twice never
 * queues twice. Mergeable updates due at the same slot go out as one email;
 * the others are marked merged into it.
 */
export const memberEmailOutbox = pgTable(
  'member_email_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** `${recipientUserId}:${kind}:${entityId}` */
    dedupeKey: text('dedupe_key').notNull().unique(),
    kind: text('kind').notNull(),
    entityId: text('entity_id').notNull(),
    partnerId: uuid('partner_id'),
    recipientUserId: uuid('recipient_user_id'),
    recipientEmail: text('recipient_email').notNull(),
    recipientName: text('recipient_name').notNull(),
    template: text('template').notNull(),
    /** The Loops data variables, the wine list included */
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    /** Asks the member to act, so it is never held back by the daily cap */
    isAction: boolean('is_action').notNull().default(false),
    isMergeable: boolean('is_mergeable').notNull().default(false),
    sendAt: timestamp('send_at', { mode: 'date' }).notNull(),
    status: text('status')
      .$type<
        'pending' | 'sending' | 'sent' | 'shadowed' | 'suppressed' | 'merged' | 'failed'
      >()
      .notNull()
      .default('pending'),
    mergedInto: uuid('merged_into'),
    /** The switch position when it went, and the address it actually went to */
    sentMode: text('sent_mode'),
    sentTo: text('sent_to'),
    sentAt: timestamp('sent_at', { mode: 'date' }),
    error: text('error'),
    ...timestamps,
  },
  (table) => [
    index('member_email_outbox_due_idx').on(table.status, table.sendAt),
    index('member_email_outbox_recipient_idx').on(table.recipientUserId, table.sendAt),
  ],
).enableRLS();

export type MemberEmailOutboxRow = typeof memberEmailOutbox.$inferSelect;

/**
 * Order emails to wine partners and distributors, waiting to be sent
 *
 * Each row is one email to one address about one order event (an activity-log
 * row). The order-emails cron writes them from the activity log and sends what
 * is due; events for the same recipient and order that arrive together are
 * sent as one email describing where the order stands now.
 */
export const orderEmailOutbox = pgTable(
  'order_email_outbox',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** `${recipientEmail}:${activityLogId}` */
    dedupeKey: text('dedupe_key').notNull().unique(),
    orderId: uuid('order_id').notNull(),
    activityLogId: uuid('activity_log_id').notNull(),
    audience: text('audience').$type<'partner' | 'distributor'>().notNull(),
    event: text('event').notNull(),
    recipientEmail: text('recipient_email').notNull(),
    recipientName: text('recipient_name').notNull(),
    /** The Loops data variables for the orderUpdate template */
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    /** Asks the recipient to act; wins over updates when events combine */
    isAction: boolean('is_action').notNull().default(false),
    sendAt: timestamp('send_at', { mode: 'date' }).notNull(),
    status: text('status')
      .$type<'pending' | 'sending' | 'sent' | 'shadowed' | 'suppressed' | 'merged' | 'failed'>()
      .notNull()
      .default('pending'),
    mergedInto: uuid('merged_into'),
    sentMode: text('sent_mode'),
    sentTo: text('sent_to'),
    sentAt: timestamp('sent_at', { mode: 'date' }),
    error: text('error'),
    ...timestamps,
  },
  (table) => [
    index('order_email_outbox_due_idx').on(table.status, table.sendAt),
    index('order_email_outbox_order_idx').on(table.orderId),
  ],
).enableRLS();

export type OrderEmailOutboxRow = typeof orderEmailOutbox.$inferSelect;

/**
 * Warehouse updates to distributors: what the warehouse did on their orders
 *
 * One row per event (pick list released, picked and packed, ready for
 * dispatch, a problem) and one per daily summary. A released pick list is
 * kept for the summary only and never emailed on its own ('info').
 */
export const distributorWarehouseUpdates = pgTable(
  'distributor_warehouse_updates',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    /** One row per event: a repeated tap or a re-run never adds a second */
    dedupeKey: text('dedupe_key').notNull().unique(),
    partnerId: uuid('partner_id').notNull(),
    kind: text('kind').$type<'received' | 'picked' | 'ready' | 'problem' | 'summary' | 'partner_summary'>().notNull(),
    /** The Zoho sales order or private client order; empty on a dispatch or summary */
    orderId: uuid('order_id'),
    batchId: uuid('batch_id'),
    data: jsonb('data').$type<Record<string, unknown>>().notNull(),
    sendAt: timestamp('send_at', { mode: 'date' }).notNull(),
    status: text('status')
      .$type<'info' | 'pending' | 'sending' | 'sent' | 'shadowed' | 'suppressed' | 'skipped' | 'failed'>()
      .notNull()
      .default('pending'),
    sentMode: text('sent_mode'),
    sentTo: text('sent_to'),
    sentAt: timestamp('sent_at', { mode: 'date' }),
    error: text('error'),
    ...timestamps,
  },
  (table) => [
    index('distributor_warehouse_updates_due_idx').on(table.status, table.sendAt),
    index('distributor_warehouse_updates_partner_idx').on(table.partnerId, table.createdAt),
  ],
).enableRLS();

export type DistributorWarehouseUpdate = typeof distributorWarehouseUpdates.$inferSelect;

/**
 * Every email the app hands to Loops, as it leaves
 *
 * Written by the Loops client itself, so no email can skip it: the Sent
 * Emails feed reads it to check that the right emails went to the right
 * people. Only the subject and a reference are kept, never the email's
 * data: a sign-in email carries a one-time link.
 */
export const emailLog = pgTable(
  'email_log',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    transactionalId: text('transactional_id').notNull(),
    /** The address it actually went to: the team inbox for a shadow copy */
    toEmail: text('to_email').notNull(),
    subject: text('subject'),
    /** Who a shadow copy was written for, from its "[SHADOW for …]" subject */
    shadowFor: text('shadow_for'),
    /** The order, shipment or statement it is about, when the email names one */
    reference: text('reference'),
    ok: boolean('ok').notNull().default(true),
    error: text('error'),
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('email_log_created_idx').on(table.createdAt)],
).enableRLS();

// ---------------------------------------------------------------------------
// Payments dashboard (Finance › Payments)
// ---------------------------------------------------------------------------

/**
 * Where each unpaid invoice, bill or manual item stands with the team
 *
 * Zoho knows what is owed; this keeps the human part: "Requested", "Waiting
 * for Kevin", the next chase date. Keyed on Zoho's text id rather than the
 * zoho_invoices row, so a sync that rewrites that table never loses it.
 */
export const paymentFollowups = pgTable(
  'payment_followups',
  {
    /** 'invoice' | 'bill' | 'manual' */
    kind: text('kind').$type<'invoice' | 'bill' | 'manual'>().notNull(),
    /** Zoho invoice id, Zoho bill id, or payment_manual_items.id */
    refId: text('ref_id').notNull(),
    status: text('status'),
    nextChaseOn: date('next_chase_on'),
    waitingOn: text('waiting_on'),
    updatedBy: uuid('updated_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [primaryKey({ columns: [table.kind, table.refId] })],
).enableRLS();

/**
 * Notes on payments, newest last; the latest is the row's "last action"
 *
 * One note can cover several invoices — a chase about a whole Centaurus
 * period is one note on its fifteen invoices — so it names them all.
 */
export const paymentNotes = pgTable(
  'payment_notes',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    kind: text('kind').$type<'invoice' | 'bill' | 'manual'>().notNull(),
    refIds: text('ref_ids').array().notNull(),
    status: text('status'),
    body: text('body').notNull(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [index('payment_notes_created_idx').on(table.createdAt)],
).enableRLS();

/**
 * Money owed that Zoho does not hold as an invoice or bill
 *
 * A refund of a duplicate payment, a supplier statement not yet entered.
 * Settled by hand, so it leaves the screen when someone says it is done.
 */
export const paymentManualItems = pgTable(
  'payment_manual_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    direction: text('direction').$type<'in' | 'out'>().notNull(),
    counterparty: text('counterparty').notNull(),
    reference: text('reference'),
    amount: doublePrecision('amount').notNull(),
    currencyCode: text('currency_code').notNull(),
    dueOn: date('due_on'),
    settledAt: timestamp('settled_at', { mode: 'date' }),
    createdBy: uuid('created_by').references(() => users.id, { onDelete: 'set null' }),
    ...timestamps,
  },
  (table) => [index('payment_manual_items_open_idx').on(table.settledAt)],
).enableRLS();
