// Billplz (Malaysian payment gateway: FPX, DuitNow, cards) — pure helpers.
// No Deno/Node specifics: Web Crypto + fetch only, so this runs in Edge Functions
// and in tests unchanged.
//
// Docs: https://www.billplz.com/api (v3 bills, X-Signature callbacks)

export interface BillplzConfig {
  apiKey: string;          // secret API key (Basic auth username)
  collectionId: string;
  sandbox: boolean;
}

export interface CreateBillInput {
  email: string;
  name: string;
  amountCents: number;
  description: string;
  callbackUrl: string;
  redirectUrl: string;
  reference: string;       // our invoice number, shown on the Billplz receipt
}

export interface CreatedBill {
  id: string;
  url: string;
}

export interface BillplzCallback {
  billId: string;
  paid: boolean;
  state: string;
  amountCents: number | null;
  paidAt: string | null;   // ISO-8601
  eventKey: string;
  raw: Record<string, string>;
}

const enc = new TextEncoder();

export function apiBase(sandbox: boolean): string {
  return sandbox ? 'https://www.billplz-sandbox.com/api/v3' : 'https://www.billplz.com/api/v3';
}

/**
 * X-Signature: every `key + value` pair except x_signature, sorted ascending
 * (case-insensitive), joined with "|", HMAC-SHA256 with the X-Signature key, hex.
 */
export function signatureSource(params: Record<string, string>): string {
  return Object.entries(params)
    .filter(([k]) => k !== 'x_signature')
    .map(([k, v]) => k + v)
    .sort((a, b) => {
      const x = a.toLowerCase();
      const y = b.toLowerCase();
      return x < y ? -1 : x > y ? 1 : 0;
    })
    .join('|');
}

export async function hmacSha256Hex(key: string, message: string): Promise<string> {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison so the signature cannot be guessed byte by byte. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function verifySignature(params: Record<string, string>, xSignatureKey: string): Promise<boolean> {
  const given = (params.x_signature ?? '').toLowerCase();
  if (!xSignatureKey || !/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = await hmacSha256Hex(xSignatureKey, signatureSource(params));
  return timingSafeEqual(expected, given);
}

/** "2026-12-06 14:03:59 +0800" → "2026-12-06T14:03:59+08:00" (null if unparseable). */
export function parsePaidAt(s: string | undefined): string | null {
  const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) ([+-])(\d{2})(\d{2})$/.exec((s ?? '').trim());
  if (!m) return null;
  const iso = `${m[1]}T${m[2]}${m[3]}${m[4]}:${m[5]}`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

function toCents(v: string | undefined): number | null {
  if (v === undefined || !/^\d+$/.test(v)) return null;
  return Number(v);
}

export function parseCallback(form: URLSearchParams): BillplzCallback {
  const raw: Record<string, string> = {};
  for (const [k, v] of form) raw[k] = v;
  const paid = raw.paid === 'true';
  return {
    billId: raw.id ?? '',
    paid,
    state: raw.state ?? '',
    // paid_amount is what actually arrived; amount is what was asked.
    amountCents: toCents(raw.paid_amount) ?? toCents(raw.amount),
    paidAt: parsePaidAt(raw.paid_at),
    eventKey: [raw.id, raw.state, raw.paid_at ?? ''].join(':'),
    raw,
  };
}

export async function createBill(cfg: BillplzConfig, input: CreateBillInput, fetchFn: typeof fetch = fetch): Promise<CreatedBill> {
  const body = new URLSearchParams({
    collection_id: cfg.collectionId,
    email: input.email,
    name: input.name.slice(0, 255),
    amount: String(input.amountCents),
    description: input.description.slice(0, 200),
    callback_url: input.callbackUrl,
    redirect_url: input.redirectUrl,
    reference_1_label: 'No. Invois',
    reference_1: input.reference.slice(0, 120),
  });
  const res = await fetchFn(`${apiBase(cfg.sandbox)}/bills`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${btoa(`${cfg.apiKey}:`)}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });
  const json = (await res.json().catch(() => null)) as { id?: string; url?: string; error?: { message?: unknown } } | null;
  if (!res.ok || !json?.id || !json.url) {
    const detail = json?.error?.message ? String(json.error.message) : `HTTP ${res.status}`;
    throw new Error(`Billplz: ${detail}`);
  }
  return { id: json.id, url: json.url };
}
