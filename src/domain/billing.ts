// Billing domain: plans, invoices and the subscription state machine.
// subscriptionStatus() mirrors app.subscription_state() in the billing migration —
// the database is authoritative; this copy only drives banners and labels.
import type { School } from './types';

export const GRACE_DAYS = 14;
const DAY = 86_400_000;

export type PaymentMethod = 'online' | 'manual';
export type InvoiceStatus = 'open' | 'paid' | 'void';

export interface BillingPlan {
  code: string;
  tier: 'basic' | 'pro' | 'ppd';
  name: string;
  description?: string;
  periodMonths: number;
  priceCents: number;
  taxRate: number;
}

export interface Invoice {
  id: string;
  number: string;
  schoolId: string;
  planCode: string;
  tier: string;
  periodMonths: number;
  description: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  currency: string;
  method: PaymentMethod;
  status: InvoiceStatus;
  billToName: string;
  billToAddress?: string;
  billToEmail: string;
  buyerReference?: string;
  issuedAt: string;
  dueAt: string;
  paidAt?: string;
  paymentReference?: string;
  coverageStart?: string;
  coverageEnd?: string;
  providerUrl?: string;
}

export interface BillToInput {
  name: string;
  email: string;
  address?: string;
  reference?: string;
}

export interface PlatformSettings {
  sellerName: string;
  sellerRegNo?: string;
  sellerAddress?: string;
  sellerEmail?: string;
  sellerPhone?: string;
  bankName?: string;
  bankAccountName?: string;
  bankAccountNo?: string;
  invoiceNote?: string;
}

export type SubscriptionState = 'trial' | 'active' | 'grace' | 'expired';

export interface SubscriptionStatus {
  state: SubscriptionState;
  /** Days until plan expiry (trial/active) or until the write lock (grace). Null when it never expires. */
  daysLeft: number | null;
  expiresAt?: string;
  lockAt?: string;
}

export function subscriptionStatus(school: Pick<School, 'plan' | 'planExpiresAt'>, now = new Date()): SubscriptionStatus {
  if (!school.planExpiresAt) return { state: 'active', daysLeft: null };
  const exp = new Date(school.planExpiresAt).getTime();
  const lock = exp + GRACE_DAYS * DAY;
  const t = now.getTime();
  const base = { expiresAt: new Date(exp).toISOString(), lockAt: new Date(lock).toISOString() };
  if (t <= exp) return { ...base, state: school.plan === 'trial' ? 'trial' : 'active', daysLeft: Math.ceil((exp - t) / DAY) };
  if (t <= lock) return { ...base, state: 'grace', daysLeft: Math.ceil((lock - t) / DAY) };
  return { ...base, state: 'expired', daysLeft: 0 };
}

/**
 * Pro features (PAJSK rubric confirmation and slips without the DRAF mark).
 * Mirrors app.pajsk_official_allowed(): Pro and PPD plans, and every trial
 * (a "reverse trial": schools see the full product, then choose a plan).
 */
export const PRO_TIERS: ReadonlyArray<School['plan']> = ['trial', 'pro', 'ppd'];
export function hasProFeatures(school: Pick<School, 'plan' | 'planExpiresAt'>, now = new Date()): boolean {
  return PRO_TIERS.includes(school.plan) && subscriptionStatus(school, now).state !== 'expired';
}

export const PLAN_LABEL: Record<School['plan'], string> = {
  trial: 'Percubaan', basic: 'Pelan Asas', pro: 'Pelan Pro', ppd: 'Pelan PPD',
};

/** Banner only when it matters: trial's last week, grace, expired. */
export function needsRenewalNotice(s: SubscriptionStatus): boolean {
  if (s.state === 'grace' || s.state === 'expired') return true;
  return s.state === 'trial' && s.daysLeft !== null && s.daysLeft <= 7;
}

export const SUBSCRIPTION_LABEL: Record<SubscriptionState, string> = {
  trial: 'Percubaan',
  active: 'Aktif',
  grace: 'Tempoh tangguh',
  expired: 'Tamat',
};

export type InvoiceDisplay = 'paid' | 'void' | 'overdue' | 'open';

export function invoiceDisplay(inv: Pick<Invoice, 'status' | 'dueAt'>, now = new Date()): InvoiceDisplay {
  if (inv.status !== 'open') return inv.status;
  return new Date(inv.dueAt).getTime() < now.getTime() ? 'overdue' : 'open';
}

export const INVOICE_LABEL: Record<InvoiceDisplay, { text: string; color: string }> = {
  paid: { text: 'Dibayar', color: '#059669' },
  open: { text: 'Belum dibayar', color: '#d97706' },
  overdue: { text: 'Lewat', color: '#dc2626' },
  void: { text: 'Dibatalkan', color: '#64748b' },
};

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  online: 'Dalam talian (FPX / DuitNow)',
  manual: 'LO / pindahan bank',
};

/** 24900 → "RM249.00"; 1234567 → "RM12,345.67" */
export function formatRM(cents: number): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const ringgit = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${neg ? '-' : ''}RM${ringgit}.${String(abs % 100).padStart(2, '0')}`;
}

export function planPricing(plan: BillingPlan) {
  const tax = Math.round(plan.priceCents * plan.taxRate);
  const total = plan.priceCents + tax;
  return { tax, total, perMonth: Math.round(total / plan.periodMonths), years: plan.periodMonths / 12 };
}

/** Saving of a multi-year plan versus paying the shortest same-tier plan repeatedly. */
export function planSaving(plan: BillingPlan, all: BillingPlan[]): number {
  const base = all
    .filter((p) => p.tier === plan.tier && p.periodMonths < plan.periodMonths)
    .sort((a, b) => a.periodMonths - b.periodMonths)[0];
  if (!base) return 0;
  const equivalent = (base.priceCents / base.periodMonths) * plan.periodMonths;
  return Math.max(0, Math.round(equivalent - plan.priceCents));
}

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export function validateBillTo(b: BillToInput): Partial<Record<keyof BillToInput, string>> {
  const e: Partial<Record<keyof BillToInput, string>> = {};
  if (b.name.trim().length < 3) e.name = 'Nama pembayar diperlukan (min. 3 aksara).';
  else if (b.name.trim().length > 150) e.name = 'Maksimum 150 aksara.';
  if (!EMAIL.test(b.email.trim())) e.email = 'E-mel tidak sah.';
  if ((b.address ?? '').length > 300) e.address = 'Maksimum 300 aksara.';
  if ((b.reference ?? '').length > 60) e.reference = 'Maksimum 60 aksara.';
  return e;
}

/** Postgres-style month arithmetic: 31 Jan + 1 month = 28/29 Feb (clamped, not overflowed). */
export function addMonths(iso: string, months: number): string {
  const d = new Date(iso);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString();
}

/** New coverage window for a payment: from max(now, current expiry), so paying early never loses days. */
export function coverageFor(currentExpiry: string | undefined, periodMonths: number, now = new Date()) {
  const start = new Date(Math.max(now.getTime(), currentExpiry ? new Date(currentExpiry).getTime() : 0)).toISOString();
  return { start, end: addMonths(start, periodMonths) };
}

// ---- e-mail outbox (operator view) ----------------------------------------
export type NotificationKind = 'expiry_14' | 'expiry_7' | 'expiry_1' | 'expired' | 'lock_7' | 'locked' | 'payment_receipt' | 'pajsk_digest' | 'pajsk_digest_advisor';
export type NotificationStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface PlatformNotification {
  id: string;
  schoolName: string;
  kind: NotificationKind;
  recipients: string[];
  status: NotificationStatus;
  attempts: number;
  lastError?: string;
  createdAt: string;
  sentAt?: string;
}

export const NOTIFICATION_LABEL: Record<NotificationKind, string> = {
  expiry_14: 'Peringatan 14 hari',
  expiry_7: 'Peringatan 7 hari',
  expiry_1: 'Peringatan 1 hari',
  expired: 'Tamat (tempoh tangguh)',
  lock_7: '7 hari sebelum dikunci',
  locked: 'Dikunci',
  payment_receipt: 'Resit bayaran',
  pajsk_digest: 'Laporan PAJSK bulanan',
  pajsk_digest_advisor: 'PAJSK bulanan (guru penasihat)',
};

export const NOTIFICATION_STATUS: Record<NotificationStatus, { text: string; color: string }> = {
  pending: { text: 'Menunggu', color: '#64748b' },
  sending: { text: 'Dihantar…', color: '#2563eb' },
  sent: { text: 'Dihantar', color: '#059669' },
  failed: { text: 'Gagal', color: '#dc2626' },
  skipped: { text: 'Dilangkau', color: '#d97706' },
};
