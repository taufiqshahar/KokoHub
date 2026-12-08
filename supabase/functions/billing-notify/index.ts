// POST /functions/v1/billing-notify   (header x-cron-secret: <CRON_SECRET>)
// Sends billing reminders, receipts and the monthly PAJSK digests (PK + guru penasihat).
// Run by pg_cron every 15 minutes (see docs/BILLING.md). Deploy with --no-verify-jwt:
// authenticity comes from the shared cron secret.
import { handleNotify, sendViaResend } from '../_shared/notify.ts';
import type { NotificationRow } from '../_shared/emails.ts';
import { requireEnv, rpc } from '../_shared/db.ts';
import { enqueueDigests, type DigestInput, type DigestSnapshot, type DueSchool } from '../_shared/digest.ts';

const env = (k: string) => Deno.env.get(k);
const SUPABASE_URL = requireEnv(env, 'SUPABASE_URL');
const SERVICE_KEY = requireEnv(env, 'SUPABASE_SERVICE_ROLE_KEY');
const service = { apiKey: SERVICE_KEY, bearer: SERVICE_KEY };
const resend = {
  apiKey: requireEnv(env, 'RESEND_API_KEY'),
  from: requireEnv(env, 'EMAIL_FROM'),
  replyTo: env('EMAIL_REPLY_TO'),
};

Deno.serve((req) =>
  handleNotify(req, {
    cronSecret: requireEnv(env, 'CRON_SECRET'),
    appUrl: requireEnv(env, 'APP_URL'),
    enqueueReminders: () => rpc<number>(SUPABASE_URL, 'billing_enqueue_reminders', {}, service),
    enqueueDigests: () => enqueueDigests({
      due: () => rpc<DueSchool[]>(SUPABASE_URL, 'pajsk_digest_due', {}, service),
      input: (school, year) => rpc<DigestInput>(SUPABASE_URL, 'pajsk_digest_input', { p_school: school, p_year: year }, service),
      previous: (school, year) => rpc<{ month: string; data: DigestSnapshot } | null>(
        SUPABASE_URL, 'pajsk_digest_previous', { p_school: school, p_year: year }, service),
      snapshot: (school, month, year, data) => rpc<void>(
        SUPABASE_URL, 'pajsk_digest_snapshot', { p_school: school, p_month: month, p_year: year, p_data: data }, service),
      enqueue: (school, month, payload, skip, advisors) => rpc<{ recorded: boolean; pending: number }>(
        SUPABASE_URL, 'pajsk_digest_enqueue',
        { p_school: school, p_month: month, p_payload: payload, p_skip_reason: skip ?? null, p_advisors: advisors }, service),
      log: (msg, extra) => console.error(`[billing-notify] ${msg}`, extra ?? ''),
    }),
    claim: (limit) => rpc<NotificationRow[]>(SUPABASE_URL, 'billing_claim_notifications', { p_limit: limit }, service),
    complete: (id, ok, error, providerId) =>
      rpc<void>(SUPABASE_URL, 'billing_complete_notification',
        { p_id: id, p_ok: ok, p_error: error ?? null, p_provider_id: providerId ?? null }, service),
    send: (m) => sendViaResend(resend, m),
    pause: (ms) => new Promise((r) => setTimeout(r, ms)),
    log: (msg, extra) => console.error(`[billing-notify] ${msg}`, extra ?? ''),
  }),
);
