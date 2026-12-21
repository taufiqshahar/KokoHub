// Starts a Billplz payment through the billing-checkout function: a Supabase Edge
// Function today (<project>/functions/v1), any HTTPS endpoint with the same contract later.
import { AppError } from './repo';

export async function startCheckout(
  functionsUrl: string, invoiceId: string, token: string | null, headers: Record<string, string> = {},
  fetchFn: typeof fetch = (...a) => fetch(...a),
): Promise<string> {
  if (!token) throw new AppError('Sesi tamat. Sila log masuk semula.', 'auth');
  let res: Response;
  try {
    res = await fetchFn(`${functionsUrl.replace(/\/+$/, '')}/billing-checkout`, {
      method: 'POST',
      headers: { ...headers, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ invoice_id: invoiceId }),
    });
  } catch {
    throw new AppError('Tiada sambungan internet. Cuba lagi.', 'network');
  }
  const body = (await res.json().catch(() => null)) as { url?: unknown; error?: unknown } | null;
  if (!res.ok) {
    throw new AppError(typeof body?.error === 'string' ? body.error : 'Gerbang pembayaran tidak dapat dihubungi. Cuba sebentar lagi.', 'checkout');
  }
  if (typeof body?.url !== 'string' || !/^https:\/\//.test(body.url)) throw new AppError('Pautan pembayaran tidak sah.', 'checkout');
  return body.url;
}
