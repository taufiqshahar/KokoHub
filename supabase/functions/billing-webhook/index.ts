// POST /functions/v1/billing-webhook — Billplz server-to-server callback.
// Deploy with --no-verify-jwt: Billplz cannot send a Supabase JWT; authenticity
// comes from the X-Signature HMAC instead.
import { handleWebhook } from '../_shared/handlers.ts';
import { requireEnv, rpc } from '../_shared/db.ts';

const env = (k: string) => Deno.env.get(k);
const SUPABASE_URL = requireEnv(env, 'SUPABASE_URL');
const SERVICE_KEY = requireEnv(env, 'SUPABASE_SERVICE_ROLE_KEY');
const X_SIGNATURE_KEY = requireEnv(env, 'BILLPLZ_X_SIGNATURE_KEY');

Deno.serve((req) =>
  handleWebhook(req, {
    xSignatureKey: X_SIGNATURE_KEY,
    recordPayment: async (a) => {
      const r = await rpc<{ outcome: string }>(SUPABASE_URL, 'billing_record_gateway_payment', {
        p_provider: 'billplz',
        p_bill_id: a.billId,
        p_event_key: a.eventKey,
        p_paid: a.paid,
        p_amount_cents: a.amountCents,
        p_paid_at: a.paidAt,
        p_payload: a.payload,
      }, { apiKey: SERVICE_KEY, bearer: SERVICE_KEY });
      return r.outcome;
    },
    log: (msg, extra) => console.error(`[billing-webhook] ${msg}`, extra ?? ''),
  }),
);
