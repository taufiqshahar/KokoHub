// kokohub-notify: billing reminders, receipts and the monthly PAJSK digests.
// Started by a Cron Trigger, never by HTTP (no public URL, no shared cron secret).
// Setup: docs/WORKERS.md.
import { sendViaResend } from '../../../supabase/functions/_shared/notify.ts';
import { rpcAt } from '../../../supabase/functions/_shared/db.ts';
import type { NotificationRow } from '../../../supabase/functions/_shared/emails.ts';
import type { DigestDeps, DigestInput, DigestSnapshot, DueSchool } from '../../../supabase/functions/_shared/digest.ts';
import { readConfig, type Config, type Env } from './env.ts';
import { consumeDigests, runScheduled } from './run.ts';
import type { ExecutionContext, MessageBatch, ScheduledController } from './platform.ts';

const log = (msg: string, extra?: unknown) => console.error(`[kokohub-notify] ${msg}`, extra === undefined ? '' : JSON.stringify(extra));

function db(c: Config) {
  const auth = { apiKey: c.dbKey, bearer: c.dbKey };
  return <T>(fn: string, args: unknown = {}) => rpcAt<T>(c.dbRestUrl, fn, args, auth);
}

function digestDeps(c: Config): Omit<DigestDeps, 'due'> {
  const call = db(c);
  return {
    input: (school, year) => call<DigestInput>('pajsk_digest_input', { p_school: school, p_year: year }),
    previous: (school, year) => call<{ month: string; data: DigestSnapshot } | null>('pajsk_digest_previous', { p_school: school, p_year: year }),
    snapshot: (school, month, year, data) => call<void>('pajsk_digest_snapshot', { p_school: school, p_month: month, p_year: year, p_data: data }),
    enqueue: (school, month, payload, skip, advisors) => call<{ recorded: boolean; pending: number }>('pajsk_digest_enqueue',
      { p_school: school, p_month: month, p_payload: payload, p_skip_reason: skip ?? null, p_advisors: advisors }),
    log,
  };
}

export default {
  fetch(): Response {
    return new Response('Not Found', { status: 404 });
  },

  async scheduled(_c: ScheduledController, env: Env, _ctx: ExecutionContext): Promise<void> {
    const c = readConfig(env);
    const call = db(c);
    const resend = { apiKey: c.resendKey, from: c.from, replyTo: c.replyTo };
    const summary = await runScheduled({
      appUrl: c.appUrl,
      enqueueReminders: () => call<number>('billing_enqueue_reminders'),
      due: () => call<DueSchool[]>('pajsk_digest_due'),
      queueSchools: (schools) => env.DIGESTS.sendBatch(schools.map((body) => ({ body }))),
      claim: (limit) => call<NotificationRow[]>('billing_claim_notifications', { p_limit: limit }),
      complete: (id, ok, error, providerId) => call<void>('billing_complete_notification',
        { p_id: id, p_ok: ok, p_error: error ?? null, p_provider_id: providerId ?? null }),
      send: (m) => sendViaResend(resend, m),
      pause: (ms) => new Promise((r) => setTimeout(r, ms)),
      log,
    });
    console.log(JSON.stringify({ job: 'notify', ...summary }));
    // Fail the invocation so it is flagged in the dashboard; the next run retries.
    if (summary.errors.length) throw new Error(summary.errors.join('; '));
  },

  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    await consumeDigests(batch.messages, digestDeps(readConfig(env)));
  },
};
