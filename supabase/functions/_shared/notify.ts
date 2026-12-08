// billing-notify: enqueue due reminders and monthly PAJSK digests, then drain the outbox.
// Side effects injected.
import { timingSafeEqual } from './billplz.ts';
import { renderNotification, type NotificationRow } from './emails.ts';

export interface OutgoingEmail {
  to: string[];
  subject: string;
  html: string;
  text: string;
  idempotencyKey: string;
}

/** What sending the outbox needs (shared by the Edge Function and the Cloudflare Worker). */
export interface DrainDeps {
  appUrl: string;
  claim(limit: number): Promise<NotificationRow[]>;
  complete(id: string, ok: boolean, error?: string, providerId?: string): Promise<void>;
  send(email: OutgoingEmail): Promise<string>;     // returns provider message id
  pause?(ms: number): Promise<void>;               // provider rate limit (Resend: 2 req/s)
  log?(msg: string, extra?: unknown): void;
}

export interface NotifyDeps extends DrainDeps {
  cronSecret: string;
  enqueueReminders(): Promise<number>;
  /** Monthly PAJSK digests (digest.ts). A failure here never stops reminders or sending. */
  enqueueDigests?(): Promise<number>;
}

const BATCH = 25;
const MAX_BATCHES = 8;   // ≤ 200 e-mails per run keeps us well inside the function time limit

export async function handleNotify(req: Request, deps: NotifyDeps): Promise<Response> {
  if (req.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
  const given = req.headers.get('x-cron-secret') ?? '';
  if (!deps.cronSecret || !timingSafeEqual(given, deps.cronSecret)) {
    return new Response('Unauthorized', { status: 401 });
  }

  const summary = { enqueued: 0, digests: 0, sent: 0, failed: 0 };
  try {
    summary.enqueued = await deps.enqueueReminders();
    if (deps.enqueueDigests) {
      try {
        summary.digests = await deps.enqueueDigests();
      } catch (e) {
        deps.log?.('digest run failed', { error: String(e) });
      }
    }
    Object.assign(summary, await drainOutbox(deps));
  } catch (e) {
    deps.log?.('notify run failed', { error: String(e), summary });
    return Response.json({ ...summary, error: 'run failed' }, { status: 500 });
  }
  return Response.json(summary);
}

/** Claims due e-mails in batches and sends them; one bad e-mail never stops the rest. */
export async function drainOutbox(deps: DrainDeps): Promise<{ sent: number; failed: number }> {
  const out = { sent: 0, failed: 0 };
  for (let b = 0; b < MAX_BATCHES; b++) {
    const rows = await deps.claim(BATCH);
    if (!rows.length) break;
    for (const row of rows) {
      try {
        const email = renderNotification(row, deps.appUrl);
        const providerId = await deps.send({ to: row.recipients, ...email, idempotencyKey: row.id });
        await deps.complete(row.id, true, undefined, providerId);
        out.sent++;
      } catch (e) {
        out.failed++;
        deps.log?.('send failed', { id: row.id, kind: row.kind, error: String(e) });
        // Best effort: if even this fails, the row is reclaimed after 30 min.
        await deps.complete(row.id, false, e instanceof Error ? e.message : String(e)).catch(() => {});
      }
      await deps.pause?.(550);
    }
    if (rows.length < BATCH) break;
  }
  return out;
}

export interface ResendConfig {
  apiKey: string;
  from: string;        // "KokoHub <bil@domain-anda.my>" — domain must be verified in Resend
  replyTo?: string;
}

/** Resend (https://resend.com) — swap for Postmark/SES by replacing this one function. */
export async function sendViaResend(cfg: ResendConfig, m: OutgoingEmail, fetchFn: typeof fetch = fetch): Promise<string> {
  if (!m.to.length) throw new Error('Tiada penerima');
  const res = await fetchFn('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': m.idempotencyKey,   // a retried send after a timeout is not delivered twice
    },
    body: JSON.stringify({
      from: cfg.from,
      to: m.to.slice(0, 50),
      subject: m.subject,
      html: m.html,
      text: m.text,
      ...(cfg.replyTo ? { reply_to: cfg.replyTo } : {}),
    }),
  });
  const body = (await res.json().catch(() => null)) as { id?: string; message?: string } | null;
  if (!res.ok || !body?.id) throw new Error(`Resend ${res.status}: ${body?.message ?? 'ralat tidak diketahui'}`);
  return body.id;
}
