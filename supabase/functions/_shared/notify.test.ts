// deno test supabase/functions   (npm run test:functions)
import { assert } from './test_assert.ts';
import { dateMs, escapeHtml, formatRM, renderNotification, type NotificationKind, type NotificationRow } from './emails.ts';
import { handleNotify, sendViaResend, type NotifyDeps, type OutgoingEmail } from './notify.ts';

const APP = 'https://app.kokohub.my/';

function row(kind: NotificationKind, payload: Record<string, unknown> = {}, over: Partial<NotificationRow> = {}): NotificationRow {
  return {
    id: `n-${kind}`, school_id: 's1', kind, invoice_id: null, recipients: ['admin@sekolah.edu.my'],
    payload: {
      school_name: 'SMK TAMAN ILMU', plan: 'basic', year: 2027, expires_at: '2027-01-31T04:00:00Z',
      lock_at: '2027-02-14T04:00:00Z', days_left: 7, days_to_lock: 5, meetings: 42, programs: 6, ...payload,
    },
    ...over,
  };
}

// ---- formatting -------------------------------------------------------------
Deno.test('Malay dates in Malaysia time; ringgit; HTML escaping', () => {
  assert.equal(dateMs('2027-01-31T04:00:00Z'), '31 Januari 2027');
  assert.equal(dateMs('2026-12-31T17:30:00Z'), '1 Januari 2027', 'UTC evening is next day in MYT');
  assert.equal(dateMs(undefined), '—');
  assert.equal(formatRM(59900), 'RM599.00');
  assert.equal(formatRM(1234567), 'RM12,345.67');
  assert.equal(escapeHtml(`<b>"A&B"</b>`), '&lt;b&gt;&quot;A&amp;B&quot;&lt;/b&gt;');
});

// ---- templates --------------------------------------------------------------
Deno.test('every kind renders a subject, html and text with the renewal / receipt link', () => {
  const kinds: NotificationKind[] = ['expiry_14', 'expiry_7', 'expiry_1', 'expired', 'lock_7', 'locked', 'payment_receipt'];
  for (const k of kinds) {
    const r = renderNotification(row(k, k === 'payment_receipt'
      ? { invoice_number: 'KH-2027-000009', total_cents: 24900, description: 'Langganan KokoHub — Sekolah · 1 tahun', paid_at: '2027-01-20T02:00:00Z', coverage_end: '2028-01-31T04:00:00Z' }
      : {}, k === 'payment_receipt' ? { invoice_id: 'inv-1' } : {}), APP);
    assert.ok(r.subject.length > 10 && r.subject.length < 90, `${k} subject length`);
    assert.ok(r.html.startsWith('<!doctype html>') && r.html.includes('Salam sejahtera'), `${k} html`);
    const link = k === 'payment_receipt' ? 'https://app.kokohub.my/#/cetak/invois/inv-1' : 'https://app.kokohub.my/#/langganan';
    assert.ok(r.text.includes(link) && r.html.includes(link), `${k} link`);
  }
});

Deno.test('reminder copy: deadline, proof of value, no-loss, LO path; trial wording', () => {
  const r = renderNotification(row('expiry_7'), APP);
  assert.equal(r.subject, 'Langganan KokoHub SMK TAMAN ILMU tamat dalam 7 hari');
  assert.ok(r.text.includes('31 Januari 2027'), 'deadline');
  assert.ok(r.text.includes('Sepanjang tahun 2027, guru-guru SMK TAMAN ILMU telah merekod 42 laporan perjumpaan dan 6 OPR'), 'proof of value');
  assert.ok(r.text.includes('tiada hari yang hilang'), 'no days lost');
  assert.ok(r.text.includes('Pesanan Tempatan (LO)'), 'LO path');

  const t = renderNotification(row('expiry_14', { plan: 'trial', days_left: 13 }), APP);
  assert.equal(t.subject, 'Tempoh percubaan KokoHub SMK TAMAN ILMU tamat dalam 13 hari');
  assert.ok(t.html.includes('>Langgan sekarang</a>'), 'trial CTA');

  const none = renderNotification(row('expiry_7', { meetings: 0, programs: 0 }), APP);
  assert.ok(!none.text.includes('telah merekod'), 'no empty proof sentence when nothing recorded');
});

Deno.test('grace / lock copy reassures data is safe', () => {
  const e = renderNotification(row('expired'), APP);
  assert.ok(e.text.includes('14 Februari 2027') && e.text.includes('kekal selamat'), 'grace end date + data safe');
  const l = renderNotification(row('lock_7'), APP);
  assert.equal(l.subject, '5 hari lagi: laporan baharu SMK TAMAN ILMU akan dikunci');
  assert.ok(renderNotification(row('locked'), APP).subject.includes('data anda selamat'));
});

Deno.test('school name is escaped in HTML (no injection via school profile)', () => {
  const r = renderNotification(row('expiry_7', { school_name: 'SMK <script>alert(1)</script>' }), APP);
  assert.ok(!r.html.includes('<script>'), 'raw tag absent');
  assert.ok(r.html.includes('&lt;script&gt;'), 'escaped');
});

Deno.test('receipt carries amount, number and coverage', () => {
  const r = renderNotification(row('payment_receipt', {
    invoice_number: 'KH-2027-000009', total_cents: 59900, description: 'Langganan KokoHub — Sekolah · 3 tahun',
    paid_at: '2027-01-20T02:00:00Z', coverage_end: '2030-01-31T04:00:00Z',
  }, { invoice_id: 'inv-9' }), APP);
  assert.equal(r.subject, 'Resit pembayaran KH-2027-000009 — KokoHub');
  assert.ok(r.text.includes('RM599.00') && r.text.includes('20 Januari 2027') && r.text.includes('31 Januari 2030'));
});

// ---- handler ----------------------------------------------------------------
function deps(rows: NotificationRow[], over: Partial<NotifyDeps> = {}) {
  const queue = [...rows];
  const sent: OutgoingEmail[] = [];
  const done: Array<[string, boolean, string | undefined, string | undefined]> = [];
  const d: NotifyDeps = {
    cronSecret: 's3cret-value',
    appUrl: APP,
    enqueueReminders: () => Promise.resolve(rows.length),
    claim: (limit) => Promise.resolve(queue.splice(0, limit)),
    complete: (id, ok, err, pid) => { done.push([id, ok, err, pid]); return Promise.resolve(); },
    send: (m) => { sent.push(m); return Promise.resolve(`msg-${sent.length}`); },
    ...over,
  };
  return { d, sent, done };
}
const call = (secret?: string, method = 'POST') =>
  new Request('https://x/functions/v1/billing-notify', { method, headers: secret ? { 'x-cron-secret': secret } : {} });

Deno.test('notify: rejects missing / wrong secret and GET', async () => {
  const { d, sent } = deps([row('expiry_7')]);
  assert.equal((await handleNotify(call(), d)).status, 401);
  assert.equal((await handleNotify(call('wrong'), d)).status, 401);
  assert.equal((await handleNotify(call('s3cret-value', 'GET'), d)).status, 405);
  const unset = deps([], { cronSecret: '' });
  assert.equal((await handleNotify(call(''), unset.d)).status, 401, 'unset secret never authorises');
  assert.equal(sent.length, 0);
});

Deno.test('notify: sends each claimed row once, with idempotency key, and records the outcome', async () => {
  const rows = [row('expiry_7'), row('locked', {}, { recipients: ['a@x.my', 'b@x.my'] })];
  const { d, sent, done } = deps(rows);
  const res = await handleNotify(call('s3cret-value'), d);
  assert.deepEqual(await res.json(), { enqueued: 2, digests: 0, sent: 2, failed: 0 });
  assert.deepEqual(sent.map((m) => [m.idempotencyKey, m.to.length]), [['n-expiry_7', 1], ['n-locked', 2]]);
  assert.deepEqual(done, [['n-expiry_7', true, undefined, 'msg-1'], ['n-locked', true, undefined, 'msg-2']]);
});

Deno.test('notify: a provider failure marks that row failed and continues', async () => {
  const rows = [row('expiry_14'), row('expiry_7')];
  const { d, done } = deps(rows, {
    send: (m) => (m.idempotencyKey === 'n-expiry_14' ? Promise.reject(new Error('Resend 429: rate limited')) : Promise.resolve('ok-id')),
  });
  const res = await handleNotify(call('s3cret-value'), d);
  assert.deepEqual(await res.json(), { enqueued: 2, digests: 0, sent: 1, failed: 1 });
  assert.deepEqual(done, [['n-expiry_14', false, 'Resend 429: rate limited', undefined], ['n-expiry_7', true, undefined, 'ok-id']]);
});

Deno.test('notify: digests are enqueued before draining; a digest failure never stops reminders', async () => {
  const order: string[] = [];
  const ok = deps([row('expiry_7')], {
    enqueueDigests: () => { order.push('digests'); return Promise.resolve(3); },
    claim: (limit) => { order.push('claim'); void limit; return Promise.resolve([]); },
  });
  assert.deepEqual(await (await handleNotify(call('s3cret-value'), ok.d)).json(), { enqueued: 1, digests: 3, sent: 0, failed: 0 });
  assert.deepEqual(order, ['digests', 'claim']);

  const logs: string[] = [];
  const bad = deps([row('expiry_7')], { enqueueDigests: () => Promise.reject(new Error('db down')), log: (m) => logs.push(m) });
  const res = await handleNotify(call('s3cret-value'), bad.d);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { enqueued: 1, digests: 0, sent: 1, failed: 0 });
  assert.deepEqual(logs, ['digest run failed']);
});

Deno.test('notify: drains multiple batches but stops at the per-run cap', async () => {
  const many = Array.from({ length: 260 }, (_, i) => row('expiry_7', {}, { id: `n${i}` }));
  const { d, sent } = deps(many);
  const res = await handleNotify(call('s3cret-value'), d);
  assert.equal((await res.json()).sent, 200);
  assert.equal(sent.length, 200, 'remaining 60 wait for the next run');
});

Deno.test('notify: database outage returns 500 (cron retries next tick)', async () => {
  const { d } = deps([], { enqueueReminders: () => Promise.reject(new Error('db down')) });
  assert.equal((await handleNotify(call('s3cret-value'), d)).status, 500);
});

// ---- Resend client -----------------------------------------------------------
Deno.test('Resend: posts JSON with bearer + idempotency key; surfaces API errors', async () => {
  let seen: { url: string; headers: Headers; body: Record<string, unknown> } | undefined;
  const ok = (async (url: string | URL | Request, init?: RequestInit) => {
    seen = { url: String(url), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) };
    return new Response(JSON.stringify({ id: 'em_1' }), { status: 200 });
  }) as typeof fetch;
  const id = await sendViaResend({ apiKey: 're_test', from: 'KokoHub <bil@kokohub.my>', replyTo: 'sokongan@kokohub.my' },
    { to: ['a@x.my'], subject: 'S', html: '<p>h</p>', text: 't', idempotencyKey: 'n-1' }, ok);
  assert.equal(id, 'em_1');
  assert.equal(seen!.url, 'https://api.resend.com/emails');
  assert.equal(seen!.headers.get('Authorization'), 'Bearer re_test');
  assert.equal(seen!.headers.get('Idempotency-Key'), 'n-1');
  assert.deepEqual([seen!.body.from, seen!.body.reply_to, seen!.body.to], ['KokoHub <bil@kokohub.my>', 'sokongan@kokohub.my', ['a@x.my']]);

  const bad = (async () => new Response(JSON.stringify({ message: 'Domain not verified' }), { status: 403 })) as typeof fetch;
  await assert.rejects(sendViaResend({ apiKey: 'k', from: 'f' }, { to: ['a@x.my'], subject: 'S', html: '', text: '', idempotencyKey: 'n' }, bad), /Domain not verified/);
  await assert.rejects(sendViaResend({ apiKey: 'k', from: 'f' }, { to: [], subject: 'S', html: '', text: '', idempotencyKey: 'n' }, ok), /Tiada penerima/);
});
