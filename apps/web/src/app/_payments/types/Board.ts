/** Where a row stands. The first four are worked out; the rest are set by the team */
export type PaymentStatus =
  | 'overdue'
  | 'not_yet_due'
  | 'awaiting_delivery'
  | 'to_pay'
  | 'requested'
  | 'confirmed'
  | 'on_hold'
  | 'waiting_kevin'
  | 'waiting_approval'
  | 'scheduled'
  | 'disputed';

/** The statuses a person can choose, per side */
export const IN_STATUSES = ['requested', 'confirmed', 'on_hold', 'disputed'] as const;
export const OUT_STATUSES = ['waiting_kevin', 'waiting_approval', 'scheduled', 'on_hold', 'disputed'] as const;
export const SET_STATUSES = [...new Set([...IN_STATUSES, ...OUT_STATUSES])] as [string, ...string[]];

export type PaymentKind = 'invoice' | 'bill' | 'manual';
export type PaymentSection = 'action' | 'chasing' | 'hold' | 'notdue';

/** An unpaid customer invoice, as read for the board */
export interface ReceivableLine {
  refId: string;
  number: string;
  customerName: string;
  invoiceDate: string;
  dueDate: string | null;
  balance: number;
  currency: string;
  subject: string | null;
  paymentTerms: string | null;
  pco: { number: string; status: string; deliveredAt: string | null } | null;
}

/** An unpaid supplier bill */
export interface PayableLine {
  refId: string;
  number: string;
  vendorName: string;
  billDate: string;
  dueDate: string | null;
  balance: number;
  currency: string;
}

/** Money owed that Zoho holds no document for */
export interface ManualLine {
  refId: string;
  direction: 'in' | 'out';
  counterparty: string;
  reference: string | null;
  amount: number;
  currency: string;
  dueOn: string | null;
}

export interface Followup {
  kind: PaymentKind;
  refId: string;
  status: string | null;
  nextChaseOn: string | null;
  waitingOn: string | null;
  updatedAt: string;
}

export interface PaymentNote {
  id: string;
  kind: PaymentKind;
  refIds: string[];
  status: string | null;
  body: string;
  byName: string | null;
  at: string;
}

/** One invoice, bill or item inside a group */
export interface GroupLine {
  refId: string;
  number: string;
  date: string | null;
  dueOn: string | null;
  amount: number;
  pco: { number: string; status: string } | null;
}

/** One row on the board: a customer's or supplier's invoices that stand together */
export interface PaymentGroup {
  key: string;
  kind: PaymentKind;
  side: 'in' | 'out';
  name: string;
  label: string;
  rule: string | null;
  currency: string;
  amount: number;
  section: PaymentSection;
  status: PaymentStatus;
  /** True when this is money in that is overdue or due now (the red tile) */
  overdue: boolean;
  dueOn: string | null;
  overdueDays: number | null;
  nextChaseOn: string | null;
  waitingOn: string | null;
  lines: GroupLine[];
  notes: PaymentNote[];
}

export interface MoneyTotal {
  currency: string;
  amount: number;
}

export interface ConsignmentMonth {
  month: string;
  count: number;
  totals: MoneyTotal[];
}
