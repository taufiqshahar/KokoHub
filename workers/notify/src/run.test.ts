import { describe, expect, it } from 'vitest';
import type { DigestDeps, DueSchool } from '../../../supabase/functions/_shared/digest.ts';
import { consumeDigests, isDueSchool, retryDelay, runScheduled, type ScheduledDeps } from './run.ts';
import { readConfig, type Env } from './env.ts';
import type { QueueMessage } from './platform.ts';

const school = (n: number): DueSchool => ({
  school_id: `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`, school_name: `SMK ${n}`, year: 2027, month: '2027-03',
  pro: false, advisors: false, recipients: ['pk@sekolah.edu.my'],
});

function scheduled(over: Partial<ScheduledDeps> = {}) {
  const queued: number[] = [];
  const logs: string[] = [];
  const deps: ScheduledDeps = {
    appUrl: 'https://app.kokohub.my',
    enqueueReminders: async () => 2,
    due: async () => Array.from({ length: 150 }, (_, i) => school(i + 1)),
    queueSchools: async (s) => { queued.push(s.length); },
    claim: async () => [],
    complete: async () => {},
    send: async () => 'id',
    log: (m) => logs.push(m),
    ...over,
  };
  return { deps, queued, logs };
}

describe('runScheduled', () => {
  it('queues one message per school, at most 100 per batch, then sends the outbox', async () => {
    const { deps, queued } = scheduled();
    expect(await runScheduled(deps)).toEqual({ reminders: 2, queued: 150, sent: 0, failed: 0, errors: [] });
    expect(queued).toEqual([100, 50]);
  });

  it('a failing step never holds back the others, and is reported', async () => {
    let claimed = false;
    const { deps, queued, logs } = scheduled({
      enqueueReminders: async () => { throw new Error('timeout'); },
      claim: async () => { claimed = true; return []; },
    });
    const s = await runScheduled(deps);
    expect(s.errors).toEqual(['reminders: timeout']);
    expect(queued).toEqual([100, 50]);
    expect(claimed).toBe(true);
    expect(logs).toEqual(['reminders failed']);
  });

  it('a queue failure is reported with what was queued before it', async () => {
    let n = 0;
    const { deps } = scheduled({ queueSchools: async () => { if (++n === 2) throw new Error('queue full'); } });
    const s = await runScheduled(deps);
    expect(s.queued).toBe(100);
    expect(s.errors).toEqual(['digests: queue full']);
  });
});

function message(body: unknown, attempts = 1) {
  const m = { id: 'm1', body, attempts, acked: false, retried: undefined as number | undefined,
    ack() { m.acked = true; }, retry(o?: { delaySeconds?: number }) { m.retried = o?.delaySeconds; } };
  return m satisfies QueueMessage<unknown>;
}

function digest(over: Partial<Omit<DigestDeps, 'due'>> = {}): Omit<DigestDeps, 'due'> {
  return {
    input: async () => ({}) as never,          // builder throws → recorded as skipped
    previous: async () => null,
    snapshot: async () => {},
    enqueue: async () => ({ recorded: true, pending: 0 }),
    ...over,
  };
}

describe('consumeDigests', () => {
  it('acks a recorded school (a build error is recorded as skipped, never retried forever)', async () => {
    const m = message(school(1));
    let skip: string | undefined;
    await consumeDigests([m], digest({ enqueue: async (_s, _m, _p, reason) => { skip = reason; return { recorded: true, pending: 0 }; } }));
    expect(m.acked).toBe(true);
    expect(skip).toMatch(/^Ralat menjana laporan/);
  });

  it('retries with back-off when records cannot be read or recorded', async () => {
    const read = message(school(1), 3);
    const rec = message(school(2), 1);
    await consumeDigests([read], digest({ input: async () => { throw new Error('timeout'); } }));
    await consumeDigests([rec], digest({ enqueue: async () => { throw new Error('timeout'); } }));
    expect([read.acked, read.retried]).toEqual([false, 240]);
    expect([rec.acked, rec.retried]).toEqual([false, 60]);
  });

  it('drops an invalid body instead of retrying it', async () => {
    const logs: string[] = [];
    const bad = [message({ school_id: 'x' }), message(null), message({ ...school(1), month: '2027-13' })];
    await consumeDigests(bad, digest({ log: (m) => logs.push(m) }));
    expect(bad.map((m) => m.acked)).toEqual([true, true, true]);
    expect(logs).toHaveLength(3);
  });

  it('back-off doubles and caps at one hour', () => {
    expect([1, 2, 3, 4, 7, 8, 20].map(retryDelay)).toEqual([60, 120, 240, 480, 3600, 3600, 3600]);
    expect(isDueSchool(school(1))).toBe(true);
  });
});

describe('readConfig', () => {
  const env = (over: Partial<Env> = {}): Env => ({
    DB_REST_URL: 'https://abc.supabase.co/rest/v1', DB_SERVICE_KEY: 'k', RESEND_API_KEY: 'r',
    EMAIL_FROM: 'KokoHub <noreply@kokohub.my>', APP_URL: 'https://app.kokohub.my',
    DIGESTS: { sendBatch: async () => {} }, ...over,
  });
  it('lists every missing setting at once', () => {
    expect(() => readConfig(env({ DB_SERVICE_KEY: '', APP_URL: undefined }))).toThrow('Missing Worker settings: DB_SERVICE_KEY, APP_URL');
  });
  it('requires https URLs', () => {
    expect(() => readConfig(env({ DB_REST_URL: 'http://abc.supabase.co/rest/v1' }))).toThrow('DB_REST_URL must use https');
    expect(() => readConfig(env({ APP_URL: 'app.kokohub.my' }))).toThrow('APP_URL is not a URL');
  });
  it('reply-to is optional', () => {
    expect(readConfig(env({ EMAIL_REPLY_TO: ' ' })).replyTo).toBeUndefined();
  });
});
