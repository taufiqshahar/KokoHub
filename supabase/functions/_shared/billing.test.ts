// deno test supabase/functions   (npm run test:functions)
// Tiny assertion helpers — keeps the functions free of any dependency.
const assert = {
  equal(actual: unknown, expected: unknown, msg = '') {
    if (actual !== expected) throw new Error(`${msg} expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  },
  deepEqual(actual: unknown, expected: unknown, msg = '') {
    const a = JSON.stringify(actual);
    const e = JSON.stringify(expected);
    if (a !== e) throw new Error(`${msg} expected ${e}, got ${a}`);
  },
  ok(cond: unknown, msg = '') {
    if (!cond) throw new Error(`assertion failed ${msg}`);
  },
  async rejects(p: Promise<unknown>, re: RegExp) {
    try {
      await p;
    } catch (e) {
      if (!re.test(String(e))) throw new Error(`rejected with ${e}, expected ${re}`);
      return;
    }
    throw new Error('expected rejection');
  },
};
import {
  createBill, hmacSha256Hex, parseCallback, parsePaidAt, signatureSource, timingSafeEqual, verifySignature,
} from './billplz.ts';
import { handleCheckout, handleWebhook, UpstreamError, type CheckoutContext, type CheckoutDeps, type WebhookDeps } from './handlers.ts';

const KEY = 'S-test-x-signature-key';

async function signed(params: Record<string, string>): Promise<Record<string, string>> {
  return { ...params, x_signature: await hmacSha256Hex(KEY, signatureSource(params)) };
}

const PAID = {
  id: 'W_79pJDk',
  collection_id: 'inbmmepb',
  paid: 'true',
  state: 'paid',
  amount: '24900',
  paid_amount: '24900',
  due_at: '2026-12-06',
  email: 'admin@sekolah.edu.my',
  mobile: '',
  name: 'SMK TAMAN ILMU',
  url: 'https://www.billplz-sandbox.com/bills/W_79pJDk',
  paid_at: '2026-12-06 14:03:59 +0800',
};

// ---- signature ------------------------------------------------------------
Deno.test('signature source: key+value, case-insensitive sort, pipe-joined, x_signature excluded', () => {
  assert.equal(
    signatureSource({ paid: 'true', Amount: '200', id: 'abc', x_signature: 'zzz', collection_id: 'c1' }),
    'Amount200|collection_idc1|idabc|paidtrue',
  );
});

Deno.test('HMAC-SHA256 matches RFC 4231 test vector', async () => {
  assert.equal(
    await hmacSha256Hex('Jefe', 'what do ya want for nothing?'),
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
  );
});

Deno.test('verifySignature accepts genuine, rejects tampered / missing / wrong key', async () => {
  const good = await signed(PAID);
  assert.equal(await verifySignature(good, KEY), true);
  assert.equal(await verifySignature({ ...good, paid_amount: '1' }, KEY), false, 'tampered amount');
  assert.equal(await verifySignature({ ...good, x_signature: '' }, KEY), false, 'missing');
  assert.equal(await verifySignature(good, 'other-key'), false, 'wrong key');
  assert.equal(await verifySignature(good, ''), false, 'unconfigured key never verifies');
  assert.equal(await verifySignature({ ...good, x_signature: good.x_signature!.toUpperCase() }, KEY), true, 'hex case-insensitive');
});

Deno.test('timingSafeEqual', () => {
  assert.equal(timingSafeEqual('abc', 'abc'), true);
  assert.equal(timingSafeEqual('abc', 'abd'), false);
  assert.equal(timingSafeEqual('abc', 'ab'), false);
});

// ---- callback parsing -------------------------------------------------------
Deno.test('parsePaidAt converts Billplz timestamps to ISO', () => {
  assert.equal(parsePaidAt('2026-12-06 14:03:59 +0800'), '2026-12-06T14:03:59+08:00');
  assert.equal(parsePaidAt(''), null);
  assert.equal(parsePaidAt('semalam'), null);
});

Deno.test('parseCallback prefers paid_amount and builds a stable event key', () => {
  const cb = parseCallback(new URLSearchParams({ ...PAID, amount: '30000' }));
  assert.equal(cb.paid, true);
  assert.equal(cb.amountCents, 24900);
  assert.equal(cb.eventKey, 'W_79pJDk:paid:2026-12-06 14:03:59 +0800');
  assert.equal(parseCallback(new URLSearchParams({ id: 'x', paid: 'false', amount: '12.5' })).amountCents, null);
});

// ---- webhook handler --------------------------------------------------------
function webhookDeps(outcome = 'applied') {
  const calls: Parameters<WebhookDeps['recordPayment']>[0][] = [];
  const deps: WebhookDeps = {
    xSignatureKey: KEY,
    recordPayment: (a) => { calls.push(a); return Promise.resolve(outcome); },
  };
  return { deps, calls };
}
const post = (body: Record<string, string>) =>
  new Request('https://x/functions/v1/billing-webhook', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(body).toString(),
  });

Deno.test('webhook: valid callback is recorded and acknowledged', async () => {
  const { deps, calls } = webhookDeps();
  const res = await handleWebhook(post(await signed(PAID)), deps);
  assert.equal(res.status, 200);
  assert.equal(calls.length, 1);
  assert.deepEqual(
    { bill: calls[0]!.billId, paid: calls[0]!.paid, amt: calls[0]!.amountCents, at: calls[0]!.paidAt },
    { bill: 'W_79pJDk', paid: true, amt: 24900, at: '2026-12-06T14:03:59+08:00' },
  );
});

Deno.test('webhook: forged callback never reaches the database', async () => {
  const { deps, calls } = webhookDeps();
  const forged = { ...(await signed({ ...PAID, paid: 'false' })), paid: 'true' };
  assert.equal((await handleWebhook(post(forged), deps)).status, 401);
  assert.equal((await handleWebhook(post(PAID), deps)).status, 401, 'unsigned');
  assert.equal(calls.length, 0);
});

Deno.test('webhook: DB failure returns 500 so Billplz retries; GET rejected', async () => {
  const deps: WebhookDeps = { xSignatureKey: KEY, recordPayment: () => Promise.reject(new Error('db down')) };
  assert.equal((await handleWebhook(post(await signed(PAID)), deps)).status, 500);
  assert.equal((await handleWebhook(new Request('https://x', { method: 'GET' }), deps)).status, 405);
});

// ---- checkout handler -------------------------------------------------------
const INVOICE = '0b6f3c1e-8a4d-4c2b-9f1e-1234567890ab';
const CTX: CheckoutContext = {
  id: INVOICE, number: 'KH-2026-000001', description: 'Langganan KokoHub — Sekolah · 1 tahun',
  total_cents: 24900, name: 'SMK TAMAN ILMU', email: 'admin@sekolah.edu.my', provider_bill_id: null, provider_url: null,
};

function checkoutDeps(over: Partial<CheckoutDeps> = {}) {
  const log: string[] = [];
  const deps: CheckoutDeps = {
    allowedOrigin: 'https://app.kokohub.my',
    appUrl: 'https://app.kokohub.my/',
    callbackUrl: 'https://p.supabase.co/functions/v1/billing-webhook',
    getContext: (id, jwt) => { log.push(`ctx:${id}:${jwt}`); return Promise.resolve(CTX); },
    createBill: (input) => { log.push(`bill:${input.amountCents}:${input.redirectUrl}`); return Promise.resolve({ id: 'B1', url: 'https://pay/B1' }); },
    attachBill: (id, bill) => { log.push(`attach:${id}:${bill.id}`); return Promise.resolve(); },
    ...over,
  };
  return { deps, log };
}
const checkoutReq = (body: unknown, jwt = 'user.jwt') =>
  new Request('https://x/functions/v1/billing-checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(jwt ? { Authorization: `Bearer ${jwt}` } : {}) },
    body: JSON.stringify(body),
  });

Deno.test('checkout: authorises as the user, creates bill from server-side amount, stores it', async () => {
  const { deps, log } = checkoutDeps();
  const res = await handleCheckout(checkoutReq({ invoice_id: INVOICE, amount: 1 }), deps);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { url: 'https://pay/B1' });
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://app.kokohub.my');
  assert.deepEqual(log, [
    `ctx:${INVOICE}:user.jwt`,
    `bill:24900:https://app.kokohub.my/#/langganan/bayar/${INVOICE}`,
    `attach:${INVOICE}:B1`,
  ]);
});

Deno.test('checkout: reuses an existing bill (double click)', async () => {
  const { deps, log } = checkoutDeps({ getContext: () => Promise.resolve({ ...CTX, provider_bill_id: 'B0', provider_url: 'https://pay/B0' }) });
  const res = await handleCheckout(checkoutReq({ invoice_id: INVOICE }), deps);
  assert.deepEqual(await res.json(), { url: 'https://pay/B0' });
  assert.equal(log.length, 0);
});

Deno.test('checkout: rejects anonymous, bad input; maps DB denial; hides gateway errors', async () => {
  const { deps } = checkoutDeps();
  assert.equal((await handleCheckout(checkoutReq({ invoice_id: INVOICE }, ''), deps)).status, 401);
  assert.equal((await handleCheckout(checkoutReq({ invoice_id: 'x; drop table' }), deps)).status, 400);
  assert.equal((await handleCheckout(new Request('https://x', { method: 'OPTIONS' }), deps)).status, 204);

  const denied = checkoutDeps({ getContext: () => Promise.reject(new UpstreamError('Invois tidak dijumpai.', 404)) });
  const r = await handleCheckout(checkoutReq({ invoice_id: INVOICE }), denied.deps);
  assert.equal(r.status, 404);
  assert.deepEqual(await r.json(), { error: 'Invois tidak dijumpai.' });

  const down = checkoutDeps({ createBill: () => Promise.reject(new Error('Billplz: secret leaked in message')) });
  const d = await handleCheckout(checkoutReq({ invoice_id: INVOICE }), down.deps);
  assert.equal(d.status, 502);
  assert.ok(!JSON.stringify(await d.json()).includes('secret'), 'gateway error details not exposed to client');
});

// ---- Billplz API client -----------------------------------------------------
Deno.test('createBill posts form data with Basic auth to sandbox and parses the bill', async () => {
  let seen: { url: string; auth: string | null; body: string } | undefined;
  const fakeFetch = (async (url: string | URL | Request, init?: RequestInit) => {
    seen = { url: String(url), auth: new Headers(init?.headers).get('Authorization'), body: String(init?.body) };
    return new Response(JSON.stringify({ id: 'B9', url: 'https://www.billplz-sandbox.com/bills/B9' }), { status: 200 });
  }) as typeof fetch;
  const bill = await createBill({ apiKey: 'sk', collectionId: 'col', sandbox: true }, {
    email: 'a@b.my', name: 'SMK', amountCents: 24900, description: 'x'.repeat(300),
    callbackUrl: 'https://cb', redirectUrl: 'https://rd', reference: 'KH-2026-000001',
  }, fakeFetch);
  assert.deepEqual(bill, { id: 'B9', url: 'https://www.billplz-sandbox.com/bills/B9' });
  assert.equal(seen!.url, 'https://www.billplz-sandbox.com/api/v3/bills');
  assert.equal(seen!.auth, `Basic ${btoa('sk:')}`);
  const form = new URLSearchParams(seen!.body);
  assert.equal(form.get('amount'), '24900');
  assert.equal(form.get('collection_id'), 'col');
  assert.equal(form.get('description')!.length, 200);

  const failing = (async () => new Response(JSON.stringify({ error: { message: ['Amount invalid'] } }), { status: 422 })) as typeof fetch;
  await assert.rejects(createBill({ apiKey: 'sk', collectionId: 'col', sandbox: false }, {
    email: 'a@b.my', name: 'SMK', amountCents: 0, description: 'x', callbackUrl: 'c', redirectUrl: 'r', reference: 'n',
  }, failing), /Amount invalid/);
});
