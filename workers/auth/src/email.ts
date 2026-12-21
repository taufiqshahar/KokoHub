// The sign-in e-mail, in the same layout as every other KokoHub e-mail.
import { renderEmail, type RenderedEmail } from '../../../supabase/functions/_shared/emails.ts';
import { sendViaResend, type ResendConfig } from '../../../supabase/functions/_shared/notify.ts';

export function magicLinkEmail(url: string): RenderedEmail {
  return renderEmail({
    subject: 'Pautan log masuk KokoHub anda',
    heading: 'Log masuk ke KokoHub',
    greeting: 'Salam sejahtera,',
    paragraphs: [
      'Tekan butang di bawah untuk log masuk. Pautan ini sah selama 15 minit dan hanya boleh digunakan sekali.',
    ],
    cta: { label: 'Log masuk', url },
    tone: 'info',
    after: ['Jika anda tidak meminta pautan ini, abaikan sahaja e-mel ini. Akaun anda kekal selamat.'],
  }, 'E-mel ini dihantar kerana seseorang meminta pautan log masuk KokoHub untuk alamat ini.');
}

export function sendMagicLink(cfg: ResendConfig, fetchFn: typeof fetch = fetch) {
  return async (to: string, url: string): Promise<void> => {
    const m = magicLinkEmail(url);
    await sendViaResend(cfg, { to: [to], ...m, idempotencyKey: crypto.randomUUID() }, fetchFn);
  };
}
