// Billing e-mail templates (Bahasa Melayu). Pure functions: row in → {subject, html, text} out.
// Copy is written to convert: concrete deadline, proof of value (this year's usage),
// "no days lost" reassurance, and the LO path for schools that cannot pay online.

export type NotificationKind =
  | 'expiry_14' | 'expiry_7' | 'expiry_1' | 'expired' | 'lock_7' | 'locked' | 'payment_receipt';

export interface NotificationRow {
  id: string;
  school_id: string;
  kind: NotificationKind;
  invoice_id: string | null;
  recipients: string[];
  payload: Record<string, unknown>;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const MONTHS = ['Januari', 'Februari', 'Mac', 'April', 'Mei', 'Jun', 'Julai', 'Ogos', 'September', 'Oktober', 'November', 'Disember'];

/** "2027-01-31T04:00:00Z" → "31 Januari 2027" (Malaysia time). */
export function dateMs(iso: unknown): string {
  if (typeof iso !== 'string' || Number.isNaN(Date.parse(iso))) return '—';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuala_Lumpur', day: 'numeric', month: 'numeric', year: 'numeric' })
    .formatToParts(new Date(iso));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return `${get('day')} ${MONTHS[get('month') - 1]} ${get('year')}`;
}

export function formatRM(cents: unknown): string {
  const n = typeof cents === 'number' ? cents : Number(cents);
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(Math.round(n));
  const ringgit = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${n < 0 ? '-' : ''}RM${ringgit}.${String(abs % 100).padStart(2, '0')}`;
}

export function escapeHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback);
const num = (v: unknown) => (typeof v === 'number' ? v : Number(v) || 0);

interface Draft {
  subject: string;
  heading: string;
  paragraphs: string[];   // plain text; escaped when rendered
  cta: { label: string; url: string };
  tone: 'info' | 'warn' | 'danger' | 'ok';
}

function draft(n: NotificationRow, appUrl: string): Draft {
  const p = n.payload;
  const school = str(p.school_name, 'sekolah anda');
  const base = appUrl.replace(/\/+$/, '');
  const renew = { label: 'Perbaharui langganan', url: `${base}/#/langganan` };
  const trial = p.plan === 'trial';
  const what = trial ? 'Tempoh percubaan KokoHub' : 'Langganan KokoHub';
  const days = num(p.days_left);
  const meetings = num(p.meetings);
  const programs = num(p.programs);
  const year = num(p.year);
  const proof = meetings + programs > 0
    ? `${year ? `Sepanjang tahun ${year}` : 'Setakat ini'}, guru-guru ${school} telah merekod ${meetings} laporan perjumpaan dan ${programs} OPR program dalam KokoHub.`
    : '';
  const noLoss = `Bayar sekarang tidak merugikan: tempoh baharu bermula selepas ${dateMs(p.expires_at)}, jadi tiada hari yang hilang.`;
  const lo = 'Sekolah perlukan Pesanan Tempatan (LO)? Jana sebut harga terus di halaman Langganan.';
  const clean = (xs: string[]) => xs.filter(Boolean);

  switch (n.kind) {
    case 'expiry_14':
    case 'expiry_7':
      return {
        subject: `${what} ${school} tamat dalam ${days} hari`,
        heading: `${what} tamat dalam ${days} hari`,
        paragraphs: clean([
          `${what} bagi ${school} akan tamat pada ${dateMs(p.expires_at)}.`,
          proof,
          trial ? `Langgan sekarang supaya guru boleh terus menghantar laporan tanpa gangguan. ${noLoss}` : noLoss,
          lo,
        ]),
        cta: { ...renew, label: trial ? 'Langgan sekarang' : renew.label },
        tone: n.kind === 'expiry_14' ? 'info' : 'warn',
      };
    case 'expiry_1':
      return {
        subject: `Esok: ${what.toLowerCase()} ${school} tamat`,
        heading: `${what} tamat esok`,
        paragraphs: clean([
          `${what} bagi ${school} tamat pada ${dateMs(p.expires_at)}.`,
          proof,
          'Bayaran dalam talian (FPX / DuitNow) mengaktifkan langganan serta-merta.',
          lo,
        ]),
        cta: { ...renew, label: trial ? 'Langgan sekarang' : renew.label },
        tone: 'warn',
      };
    case 'expired':
      return {
        subject: `${what} ${school} telah tamat — 14 hari tempoh tangguh`,
        heading: `${what} telah tamat`,
        paragraphs: clean([
          `${what} bagi ${school} tamat pada ${dateMs(p.expires_at)}.`,
          `Jangan risau: semua fungsi masih berjalan sehingga ${dateMs(p.lock_at)}. Selepas tarikh itu, laporan dan OPR baharu tidak boleh dihantar.`,
          'Semua data sedia ada kekal selamat dan boleh dieksport pada bila-bila masa.',
          lo,
        ]),
        cta: renew,
        tone: 'warn',
      };
    case 'lock_7':
      return {
        subject: `${num(p.days_to_lock)} hari lagi: laporan baharu ${school} akan dikunci`,
        heading: `Laporan baharu dikunci dalam ${num(p.days_to_lock)} hari`,
        paragraphs: clean([
          `Langganan ${school} telah tamat pada ${dateMs(p.expires_at)}. Mulai ${dateMs(p.lock_at)}, guru tidak lagi boleh menghantar laporan perjumpaan dan OPR baharu.`,
          proof,
          'Perbaharui sebelum tarikh itu supaya kerja guru tidak terganggu.',
          lo,
        ]),
        cta: renew,
        tone: 'danger',
      };
    case 'locked':
      return {
        subject: `Laporan baharu ${school} kini dikunci — data anda selamat`,
        heading: 'Penghantaran laporan baharu dikunci',
        paragraphs: clean([
          `Langganan ${school} telah tamat dan tempoh tangguh 14 hari telah berakhir.`,
          'Semua rekod sedia ada masih boleh dilihat, dicetak dan dieksport.',
          'Perbaharui untuk membuka semula penghantaran laporan. Bayaran dalam talian berkuat kuasa serta-merta.',
          lo,
        ]),
        cta: renew,
        tone: 'danger',
      };
    case 'payment_receipt':
      return {
        subject: `Resit pembayaran ${str(p.invoice_number)} — KokoHub`,
        heading: 'Terima kasih, bayaran diterima',
        paragraphs: [
          `Bayaran ${formatRM(p.total_cents)} bagi ${str(p.description, 'langganan KokoHub')} telah diterima pada ${dateMs(p.paid_at)}.`,
          `Langganan ${school} kini aktif hingga ${dateMs(p.coverage_end)}.`,
          'Resit rasmi boleh dicetak atau disimpan sebagai PDF melalui pautan di bawah.',
        ],
        cta: { label: 'Lihat & cetak resit', url: `${base}/#/cetak/invois/${encodeURIComponent(n.invoice_id ?? '')}` },
        tone: 'ok',
      };
  }
}

const TONE = { info: '#2563eb', warn: '#d97706', danger: '#dc2626', ok: '#059669' } as const;

export function renderNotification(n: NotificationRow, appUrl: string): RenderedEmail {
  const d = draft(n, appUrl);
  const school = str(n.payload.school_name, 'sekolah anda');
  const footer = `E-mel ini dihantar kepada pentadbir KokoHub ${school}. Ada soalan? Balas e-mel ini.`;

  const text = [
    'Salam sejahtera Tuan/Puan,',
    '',
    ...d.paragraphs.flatMap((x) => [x, '']),
    `${d.cta.label}: ${d.cta.url}`,
    '',
    '—',
    footer,
  ].join('\n');

  const html = `<!doctype html>
<html lang="ms"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(d.subject)}</title></head>
<body style="margin:0;padding:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#042f2e;padding:16px 24px;color:#ffffff;font-weight:bold;font-size:16px">KokoHub</td></tr>
<tr><td style="height:4px;background:${TONE[d.tone]}"></td></tr>
<tr><td style="padding:24px">
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3">${escapeHtml(d.heading)}</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.55">Salam sejahtera Tuan/Puan,</p>
${d.paragraphs.map((x) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.55">${escapeHtml(x)}</p>`).join('\n')}
<p style="margin:20px 0 8px"><a href="${escapeHtml(d.cta.url)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px;font-size:15px">${escapeHtml(d.cta.label)}</a></p>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.5">${escapeHtml(footer)}</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  return { subject: d.subject, html, text };
}
