// HTTP handlers for the billing Edge Functions. All side effects are injected,
// so the full request → response behaviour is unit-tested without a network.
import { parseCallback, verifySignature, type CreateBillInput, type CreatedBill } from './billplz.ts';

export interface CheckoutContext {
  id: string;
  number: string;
  description: string;
  total_cents: number;
  name: string;
  email: string;
  provider_bill_id: string | null;
  provider_url: string | null;
}

export class UpstreamError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export interface CheckoutDeps {
  allowedOrigin: string;   // the app's origin, for CORS
  appUrl: string;          // where Billplz sends the payer back
  callbackUrl: string;     // public URL of billing-webhook
  /** Runs billing_checkout_context AS THE CALLER (their JWT) — the DB authorises. */
  getContext(invoiceId: string, userJwt: string): Promise<CheckoutContext>;
  createBill(input: CreateBillInput): Promise<CreatedBill>;
  /** Service role: store the bill on the invoice. */
  attachBill(invoiceId: string, bill: CreatedBill): Promise<void>;
  log?(msg: string, extra?: unknown): void;
}

export interface WebhookDeps {
  xSignatureKey: string;
  /** Service role: billing_record_gateway_payment. Returns the outcome. */
  recordPayment(args: {
    billId: string;
    eventKey: string;
    paid: boolean;
    amountCents: number | null;
    paidAt: string | null;
    payload: Record<string, string>;
  }): Promise<string>;
  log?(msg: string, extra?: unknown): void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function cors(origin: string): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    Vary: 'Origin',
  };
}

function json(body: unknown, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

export async function handleCheckout(req: Request, deps: CheckoutDeps): Promise<Response> {
  const h = cors(deps.allowedOrigin);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return json({ error: 'Kaedah tidak dibenarkan.' }, 405, h);

  const auth = req.headers.get('authorization') ?? '';
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!jwt) return json({ error: 'Sila log masuk.' }, 401, h);

  const body = (await req.json().catch(() => null)) as { invoice_id?: unknown } | null;
  const invoiceId = typeof body?.invoice_id === 'string' ? body.invoice_id : '';
  if (!UUID.test(invoiceId)) return json({ error: 'Invois tidak sah.' }, 400, h);

  let ctx: CheckoutContext;
  try {
    ctx = await deps.getContext(invoiceId, jwt);
  } catch (e) {
    const status = e instanceof UpstreamError && e.status < 500 ? e.status : 502;
    return json({ error: e instanceof Error ? e.message : 'Ralat.' }, status, h);
  }

  // Double-click / retry: reuse the bill already created for this invoice.
  if (ctx.provider_bill_id && ctx.provider_url) return json({ url: ctx.provider_url }, 200, h);

  try {
    const bill = await deps.createBill({
      email: ctx.email,
      name: ctx.name,
      amountCents: ctx.total_cents,
      description: `${ctx.number} ${ctx.description}`,
      callbackUrl: deps.callbackUrl,
      redirectUrl: `${deps.appUrl.replace(/\/+$/, '')}/#/langganan/bayar/${ctx.id}`,
      reference: ctx.number,
    });
    await deps.attachBill(ctx.id, bill);
    return json({ url: bill.url }, 200, h);
  } catch (e) {
    deps.log?.('checkout failed', { invoice: ctx.id, error: String(e) });
    return json({ error: 'Gerbang pembayaran tidak dapat dihubungi. Cuba sebentar lagi.' }, 502, h);
  }
}

export async function handleWebhook(req: Request, deps: WebhookDeps): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  const form = new URLSearchParams(await req.text());
  const cb = parseCallback(form);

  if (!cb.billId || !(await verifySignature(cb.raw, deps.xSignatureKey))) {
    deps.log?.('rejected callback: bad signature', { bill: cb.billId });
    return new Response('Invalid signature', { status: 401 });
  }

  try {
    const outcome = await deps.recordPayment({
      billId: cb.billId,
      eventKey: cb.eventKey,
      paid: cb.paid,
      amountCents: cb.amountCents,
      paidAt: cb.paidAt,
      payload: cb.raw,
    });
    if (outcome === 'amount_mismatch' || outcome === 'unknown_bill') {
      deps.log?.(`callback needs attention: ${outcome}`, { bill: cb.billId });
    }
    // 200 for every recorded outcome: retrying would not change it.
    return new Response('OK', { status: 200 });
  } catch (e) {
    deps.log?.('callback processing failed', { bill: cb.billId, error: String(e) });
    // Non-2xx makes Billplz retry later — what we want for a transient DB error.
    return new Response('Retry', { status: 500 });
  }
}
