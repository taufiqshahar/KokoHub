import { describe, expect, it } from 'vitest';
import {
  addMonths, coverageFor, formatRM, hasProFeatures, invoiceDisplay, needsRenewalNotice, planPricing, planSaving, subscriptionStatus, validateBillTo,
  type BillingPlan,
} from './billing';

const NOW = new Date('2026-12-06T12:00:00Z');
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

describe('subscriptionStatus (mirrors app.subscription_state)', () => {
  it('trial and active before expiry, with days left', () => {
    expect(subscriptionStatus({ plan: 'trial', planExpiresAt: days(23) }, NOW)).toMatchObject({ state: 'trial', daysLeft: 23 });
    expect(subscriptionStatus({ plan: 'basic', planExpiresAt: days(200) }, NOW)).toMatchObject({ state: 'active', daysLeft: 200 });
  });
  it('14-day grace after expiry counts down to the lock', () => {
    expect(subscriptionStatus({ plan: 'basic', planExpiresAt: days(-10) }, NOW)).toMatchObject({ state: 'grace', daysLeft: 4 });
  });
  it('expired after grace; null expiry never expires', () => {
    expect(subscriptionStatus({ plan: 'basic', planExpiresAt: days(-15) }, NOW).state).toBe('expired');
    expect(subscriptionStatus({ plan: 'ppd' }, NOW)).toEqual({ state: 'active', daysLeft: null });
  });
  it('notice only in the last trial week, grace and expired', () => {
    expect(needsRenewalNotice(subscriptionStatus({ plan: 'trial', planExpiresAt: days(8) }, NOW))).toBe(false);
    expect(needsRenewalNotice(subscriptionStatus({ plan: 'trial', planExpiresAt: days(7) }, NOW))).toBe(true);
    expect(needsRenewalNotice(subscriptionStatus({ plan: 'basic', planExpiresAt: days(3) }, NOW))).toBe(false);
    expect(needsRenewalNotice(subscriptionStatus({ plan: 'basic', planExpiresAt: days(-1) }, NOW))).toBe(true);
  });
});

describe('money', () => {
  it('formats ringgit with thousands separators', () => {
    expect(formatRM(24900)).toBe('RM249.00');
    expect(formatRM(1234567)).toBe('RM12,345.67');
    expect(formatRM(5)).toBe('RM0.05');
  });
  const y1: BillingPlan = { code: 'sekolah-1y', tier: 'basic', name: '1y', periodMonths: 12, priceCents: 24900, taxRate: 0 };
  const y3: BillingPlan = { code: 'sekolah-3y', tier: 'basic', name: '3y', periodMonths: 36, priceCents: 59900, taxRate: 0 };
  it('per-month price and multi-year saving', () => {
    expect(planPricing(y1)).toMatchObject({ total: 24900, perMonth: 2075, years: 1 });
    expect(planSaving(y3, [y1, y3])).toBe(14800);
    expect(planSaving(y1, [y1, y3])).toBe(0);
  });
  it('tax is added on top of the price', () => {
    expect(planPricing({ ...y1, taxRate: 0.08 })).toMatchObject({ tax: 1992, total: 26892 });
  });
});

describe('invoices', () => {
  it('open past due shows as overdue', () => {
    expect(invoiceDisplay({ status: 'open', dueAt: days(-1) }, NOW)).toBe('overdue');
    expect(invoiceDisplay({ status: 'open', dueAt: days(1) }, NOW)).toBe('open');
    expect(invoiceDisplay({ status: 'paid', dueAt: days(-1) }, NOW)).toBe('paid');
  });
  it('validates bill-to', () => {
    expect(validateBillTo({ name: 'SMK X', email: 'a@b.my' })).toEqual({});
    expect(Object.keys(validateBillTo({ name: 'X', email: 'bukan' }))).toEqual(['name', 'email']);
  });
});

describe('coverage', () => {
  it('month arithmetic clamps like Postgres', () => {
    expect(addMonths('2026-01-31T00:00:00.000Z', 1)).toBe('2026-02-28T00:00:00.000Z');
    expect(addMonths('2026-12-06T12:00:00.000Z', 12)).toBe('2027-12-06T12:00:00.000Z');
  });
  it('paying early keeps remaining days; paying late starts today', () => {
    expect(coverageFor(days(20), 12, NOW).start).toBe(days(20));
    expect(coverageFor(days(-30), 12, NOW).start).toBe(NOW.toISOString());
  });
});

describe('hasProFeatures (mirrors app.pajsk_official_allowed)', () => {
  const now = new Date('2026-06-01T00:00:00Z');
  it('trial, pro and ppd have Pro features until the subscription expires; basic never does', () => {
    expect(hasProFeatures({ plan: 'trial', planExpiresAt: '2026-06-20T00:00:00Z' }, now)).toBe(true);
    expect(hasProFeatures({ plan: 'pro', planExpiresAt: '2026-05-25T00:00:00Z' }, now)).toBe(true); // grace
    expect(hasProFeatures({ plan: 'ppd' }, now)).toBe(true);
    expect(hasProFeatures({ plan: 'basic', planExpiresAt: '2027-01-01T00:00:00Z' }, now)).toBe(false);
    expect(hasProFeatures({ plan: 'pro', planExpiresAt: '2026-01-01T00:00:00Z' }, now)).toBe(false);
    expect(hasProFeatures({ plan: 'trial', planExpiresAt: '2026-04-01T00:00:00Z' }, now)).toBe(false);
  });
});
