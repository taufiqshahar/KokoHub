// Wiring: the Worker calls the same RPCs, with the same arguments, as the Edge Function.
import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './index.ts';
import type { Env } from './env.ts';
import type { DueSchool } from '../../../supabase/functions/_shared/digest.ts';

const SCHOOL: DueSchool = {
  school_id: '00000000-0000-0000-0000-000000000001', school_name: 'SMK SATU', year: 2027, month: '2027-03',
  pro: false, advisors: false, recipients: ['pk@sekolah.edu.my'],
};

function setup(rpcs: Record<string, unknown>) {
  const calls: Array<[string, unknown, string | null]> = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    const fn = url.replace('https://db.example.my/rest/v1/rpc/', '');
    calls.push([fn, JSON.parse(String(init.body)), new Headers(init.headers).get('authorization')]);
    if (!(fn in rpcs)) return new Response(JSON.stringify({ message: `unexpected ${fn}` }), { status: 404 });
    return new Response(JSON.stringify(rpcs[fn]), { status: 200 });
  }));
  const sent: unknown[] = [];
  const env: Env = {
    DB_REST_URL: 'https://db.example.my/rest/v1', DB_SERVICE_KEY: 'svc', RESEND_API_KEY: 'r',
    EMAIL_FROM: 'KokoHub <noreply@kokohub.my>', APP_URL: 'https://app.kokohub.my',
    DIGESTS: { sendBatch: async (m) => { sent.push(...m); } },
  };
  return { calls, sent, env };
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('worker', () => {
  it('has no HTTP surface', async () => {
    expect(worker.fetch().status).toBe(404);
  });

  it('scheduled: reminders, queue per school, outbox', async () => {
    const { calls, sent, env } = setup({ billing_enqueue_reminders: 0, pajsk_digest_due: [SCHOOL], billing_claim_notifications: [] });
    await worker.scheduled({ scheduledTime: 0, cron: '*/15 * * * *' }, env, { waitUntil: () => {} });
    expect(calls.map((c) => c[0])).toEqual(['billing_enqueue_reminders', 'pajsk_digest_due', 'billing_claim_notifications']);
    expect(calls[2]![1]).toEqual({ p_limit: 25 });
    expect(calls.every((c) => c[2] === 'Bearer svc')).toBe(true);
    expect(sent).toEqual([{ body: SCHOOL }]);
  });

  it('scheduled: fails the invocation when a step fails', async () => {
    const { env } = setup({ pajsk_digest_due: [], billing_claim_notifications: [] });
    await expect(worker.scheduled({ scheduledTime: 0, cron: '' }, env, { waitUntil: () => {} }))
      .rejects.toThrow('reminders: unexpected billing_enqueue_reminders');
  });

  it('queue: one school through input → enqueue, then ack', async () => {
    const { calls, env } = setup({ pajsk_digest_input: {}, pajsk_digest_previous: null, pajsk_digest_enqueue: { recorded: true, pending: 1 } });
    let acked = false;
    await worker.queue({ queue: 'kokohub-digests', messages: [{ id: '1', body: SCHOOL, attempts: 1, ack: () => { acked = true; }, retry: () => {} }] }, env);
    expect(calls.map((c) => c[0]).sort()).toEqual(['pajsk_digest_enqueue', 'pajsk_digest_input', 'pajsk_digest_previous']);
    expect(calls.find((c) => c[0] === 'pajsk_digest_input')![1]).toEqual({ p_school: SCHOOL.school_id, p_year: 2027 });
    expect(acked).toBe(true);
  });

  it('a missing setting fails loudly before any call', async () => {
    const { calls, env } = setup({});
    await expect(worker.scheduled({ scheduledTime: 0, cron: '' }, { ...env, DB_SERVICE_KEY: '' }, { waitUntil: () => {} }))
      .rejects.toThrow('Missing Worker settings: DB_SERVICE_KEY');
    expect(calls).toEqual([]);
  });
});
