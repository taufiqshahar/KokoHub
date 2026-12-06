// POST /functions/v1/billing-checkout  { invoice_id }  (Authorization: Bearer <user JWT>)
// → { url } — the Billplz payment page for an open online invoice.
import { createBill } from '../_shared/billplz.ts';
import { handleCheckout, type CheckoutContext } from '../_shared/handlers.ts';
import { requireEnv, rpc } from '../_shared/db.ts';

const env = (k: string) => Deno.env.get(k);
const SUPABASE_URL = requireEnv(env, 'SUPABASE_URL');
const ANON_KEY = requireEnv(env, 'SUPABASE_ANON_KEY');
const SERVICE_KEY = requireEnv(env, 'SUPABASE_SERVICE_ROLE_KEY');
const APP_URL = requireEnv(env, 'APP_URL');
const billplz = {
  apiKey: requireEnv(env, 'BILLPLZ_API_KEY'),
  collectionId: requireEnv(env, 'BILLPLZ_COLLECTION_ID'),
  sandbox: env('BILLPLZ_SANDBOX') !== 'false',   // safe default: sandbox unless explicitly live
};

Deno.serve((req) =>
  handleCheckout(req, {
    allowedOrigin: new URL(APP_URL).origin,
    appUrl: APP_URL,
    callbackUrl: `${SUPABASE_URL}/functions/v1/billing-webhook`,
    getContext: (invoiceId, jwt) =>
      rpc<CheckoutContext>(SUPABASE_URL, 'billing_checkout_context', { p_invoice: invoiceId }, { apiKey: ANON_KEY, bearer: jwt }),
    createBill: (input) => createBill(billplz, input),
    attachBill: (invoiceId, bill) =>
      rpc<void>(SUPABASE_URL, 'billing_attach_bill',
        { p_invoice: invoiceId, p_provider: 'billplz', p_bill_id: bill.id, p_url: bill.url },
        { apiKey: SERVICE_KEY, bearer: SERVICE_KEY }),
    log: (msg, extra) => console.error(`[billing-checkout] ${msg}`, extra ?? ''),
  }),
);
