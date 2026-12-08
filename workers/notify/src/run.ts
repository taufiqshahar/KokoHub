// Background jobs on Cloudflare Workers: the same reminders, PAJSK digests and outbox
// as the Supabase Edge Function, reusing its tested cores. Side effects injected.
//
//   cron (every 15 min) → runScheduled: reminders, one queue message per school owed a
//                         digest, then send the outbox
//   queue consumer      → consumeDigests: one school's digest per message, retried with
//                         back-off; after max_retries it lands in the dead-letter queue
import { drainOutbox, type DrainDeps } from '../../../supabase/functions/_shared/notify.ts';
import { enqueueSchoolDigest, type DigestDeps, type DueSchool } from '../../../supabase/functions/_shared/digest.ts';
import type { QueueMessage } from './platform.ts';

export interface ScheduledDeps extends DrainDeps {
  enqueueReminders(): Promise<number>;
  due(): Promise<DueSchool[]>;
  queueSchools(schools: DueSchool[]): Promise<void>;
}

export interface RunSummary {
  reminders: number;
  queued: number;
  sent: number;
  failed: number;
  /** Steps that failed; the caller fails the invocation so it shows in the dashboard. */
  errors: string[];
}

const QUEUE_BATCH = 100;   // Queues accepts up to 100 messages per sendBatch

/** Each step runs even if an earlier one failed: a reminder error must not hold back sending. */
export async function runScheduled(deps: ScheduledDeps): Promise<RunSummary> {
  const s: RunSummary = { reminders: 0, queued: 0, sent: 0, failed: 0, errors: [] };
  const step = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e) {
      s.errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`);
      deps.log?.(`${name} failed`, { error: String(e) });
    }
  };
  await step('reminders', async () => { s.reminders = await deps.enqueueReminders(); });
  await step('digests', async () => {
    const schools = await deps.due();
    for (let i = 0; i < schools.length; i += QUEUE_BATCH) {
      const chunk = schools.slice(i, i + QUEUE_BATCH);
      await deps.queueSchools(chunk);
      s.queued += chunk.length;
    }
  });
  await step('outbox', async () => { Object.assign(s, await drainOutbox(deps)); });
  return s;
}

/** Back-off for a school whose records could not be read: 1, 2, 4, 8 … minutes, at most 1 hour. */
export function retryDelay(attempts: number): number {
  return Math.min(3600, 60 * 2 ** Math.max(0, attempts - 1));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A queue body is data from our own producer, but a bad one must not loop forever. */
export function isDueSchool(v: unknown): v is DueSchool {
  const x = v as Partial<DueSchool> | null;
  return !!x && typeof x === 'object'
    && typeof x.school_id === 'string' && UUID.test(x.school_id)
    && typeof x.school_name === 'string'
    && typeof x.year === 'number' && Number.isInteger(x.year)
    && typeof x.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(x.month)
    && typeof x.pro === 'boolean' && typeof x.advisors === 'boolean'
    && Array.isArray(x.recipients) && x.recipients.every((r) => typeof r === 'string');
}

export async function consumeDigests(messages: readonly QueueMessage<unknown>[], deps: Omit<DigestDeps, 'due'>): Promise<void> {
  for (const m of messages) {
    if (!isDueSchool(m.body)) {
      deps.log?.('digest message dropped (invalid body)', { id: m.id });
      m.ack();
      continue;
    }
    const r = await enqueueSchoolDigest(m.body, deps);
    if (r.status === 'recorded') m.ack();
    else m.retry({ delaySeconds: retryDelay(m.attempts) });
  }
}
