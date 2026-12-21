// E-mail templates (Bahasa Melayu): billing reminders, receipts and the monthly PAJSK digest.
// Pure functions: row in → {subject, html, text} out.
// Copy is written to convert: concrete deadline, proof of value (this year's usage),
// "no days lost" reassurance, and the LO path for schools that cannot pay online.

export type NotificationKind =
  | 'expiry_14' | 'expiry_7' | 'expiry_1' | 'expired' | 'lock_7' | 'locked' | 'payment_receipt' | 'pajsk_digest' | 'pajsk_digest_advisor';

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

export interface Draft {
  subject: string;
  heading: string;
  paragraphs: string[];   // plain text; escaped when rendered
  cta: { label: string; url: string };
  tone: 'info' | 'warn' | 'danger' | 'ok';
  /** After the paragraphs: a short list, then a table (both escaped when rendered). */
  bullets?: string[];
  table?: { head: string[]; rows: string[][] };
  /** After the table, before the button. */
  after?: string[];
  footer?: string;
  /** Defaults to "Salam sejahtera Tuan/Puan,". */
  greeting?: string;
  /** Good news shown in a box before the paragraphs (e.g. progress since last month). */
  highlight?: string;
}

/** "2027-03" → "Mac 2027". */
export function monthMs(key: unknown): string {
  const m = /^(\d{4})-(\d{2})$/.exec(str(key));
  const i = m ? Number(m[2]) - 1 : -1;
  return m && i >= 0 && i < 12 ? `${MONTHS[i]} ${m[1]}` : '';
}

const LEVER_LINE: Record<string, string> = {
  aktif: 'ditanda sebagai ahli aktif oleh guru penasihat',
  penilaian: 'dinilai komitmen dan sumbangan',
  kehadiran: 'hadir beberapa perjumpaan lagi',
  penglibatan: 'menyertai satu program peringkat zon atau daerah',
  ekstra: 'diberi markah ekstra kurikulum (contohnya NILAM atau khidmat masyarakat)',
};

/** Names often carry their own title ("PN. ROZITA"): never "Cikgu PN. ROZITA". */
export function addressTeacher(name: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  if (!n) return 'Cikgu';
  return /^(CIKGU|CGU|PN|PUAN|EN|ENCIK|TN|TUAN|CIK|DR|HJ|HAJI|HJH|HAJAH|USTAZ|USTAZAH|USTAZHAH|IR|PROF|DATO'?|DATIN|DATUK)\b\.?/i.test(n)
    ? n : `Cikgu ${n}`;
}

/** "Sejak laporan Mac 2027: 9 murid naik gred, ..." — or '' when there is nothing to compare. */
export function progressLine(raw: unknown): string {
  if (!raw || typeof raw !== 'object') return '';
  const p = raw as Record<string, unknown>;
  const since = monthMs(p.since);
  if (!since) return '';
  const improved = num(p.improved);
  const fromList = num(p.from_list);
  const down = num(p.down);
  const delta = num(p.avg_delta);
  const pts = (v: number) => Math.abs(v).toFixed(2).replace(/\.?0+$/, '');
  const parts = [improved > 0
    ? `Sejak laporan ${since}: ${improved} murid naik gred${fromList ? `, termasuk ${fromList} daripada senarai bulan lepas` : ''}.`
    : `Sejak laporan ${since}: belum ada murid naik gred. Tindakan dalam senarai di bawah boleh mengubahnya bulan ini.`];
  if (delta >= 0.01) parts.push(`Purata markah murid meningkat ${pts(delta)} markah.`);
  else if (delta <= -0.01) parts.push(`Purata markah murid turun ${pts(delta)} markah.`);
  if (down > 0) parts.push(`${down} murid turun gred, biasanya kerana pembetulan data atau perubahan rubrik. Semak tab Markah murid.`);
  return parts.join(' ');
}

function advisorDraft(n: NotificationRow, base: string, school: string): Draft {
  const p = n.payload;
  const near = num(p.near);
  const month = monthMs(p.month);
  const units = Array.isArray(p.units) ? p.units.map((u) => str(u)).filter(Boolean) : [];
  const rows = Array.isArray(p.rows) ? (p.rows as Record<string, unknown>[]) : [];
  const where = units.length ? units.join(', ') : 'unit anda';
  const mark = (v: unknown) => num(v).toFixed(2).replace(/\.?0+$/, '');
  return {
    subject: `PAJSK ${month}: ${near} murid unit anda boleh naik gred`,
    heading: `${near} murid ${units.length === 1 ? units[0] : 'unit anda'} boleh naik gred`,
    greeting: `Salam sejahtera ${addressTeacher(str(p.teacher_name))},`,
    highlight: p.progress && typeof p.progress === 'object' && num((p.progress as Record<string, unknown>).improved) > 0
      ? `Sejak laporan ${monthMs((p.progress as Record<string, unknown>).since)}: ${num((p.progress as Record<string, unknown>).improved)} murid ${where} naik gred. Terima kasih atas usaha Cikgu.`
      : undefined,
    paragraphs: [
      `Bulan ini, ${near} murid ${where} berada dalam lingkungan 5 markah daripada gred PAJSK seterusnya. Tindakan di sebelah setiap nama sudah mencukupi untuk murid itu naik satu gred.`,
    ],
    table: {
      head: ['Murid', 'Kelas', 'Markah', 'Tindakan'],
      rows: rows.map((t) => [str(t.name), str(t.class_name), `${mark(t.final)} (${str(t.grade)} → ${str(t.next)})`, str(t.action)]),
    },
    after: [
      ...(near > rows.length ? [`Senarai ini menunjukkan ${rows.length} murid pertama. Senarai penuh ada di tab Peluang naik gred.`] : []),
      'Tanda ahli aktif dan nilai komitmen + sumbangan di tab Penilaian unit. Kehadiran dikira daripada laporan perjumpaan, dan penglibatan daripada OPR program.',
      ...(p.confirmed === false ? ['Nota: rubrik PAJSK tahun ini belum disahkan oleh PK, jadi markah ialah anggaran.'] : []),
    ],
    cta: { label: 'Buka Penilaian unit', url: `${base}/#/pajsk?tab=unit` },
    tone: 'info',
    footer: `Anda menerima e-mel ini sebagai guru penasihat ${where} di ${school} (KokoHub). Pentadbir sekolah boleh mematikan e-mel ini di halaman Tetapan.`,
  };
}

function digestDraft(n: NotificationRow, base: string, school: string): Draft {
  const p = n.payload;
  const near = num(p.near);
  const toB = num(p.to_b);
  const month = monthMs(p.month);
  const pro = p.pro === true;
  const counts = (p.counts && typeof p.counts === 'object' ? p.counts : {}) as Record<string, unknown>;
  const top = Array.isArray(p.top) ? (p.top as Record<string, unknown>[]) : [];
  const grades = (p.grades && typeof p.grades === 'object' ? p.grades : {}) as Record<string, unknown>;
  const spread = Object.keys(grades).sort().map((g) => `${g}: ${num(grades[g])}`).join(' · ');
  const mark = (v: unknown) => num(v).toFixed(2).replace(/\.?0+$/, '');

  return {
    subject: `PAJSK ${month}: ${near} murid boleh naik gred dengan satu tindakan`,
    heading: `${near} murid boleh naik gred bulan ini`,
    highlight: progressLine(p.progress) || undefined,
    paragraphs: [
      `Laporan PAJSK bulanan ${school}${month ? ` bagi ${month}` : ''}: ${near} murid berada dalam lingkungan 5 markah daripada gred seterusnya dan boleh naik dengan satu tindakan sahaja${toB ? `, termasuk ${toB} murid yang boleh naik ke gred B` : ''}.`,
      ...(spread ? [`Taburan gred semasa (${num(p.graded)} murid): ${spread}.`] : []),
      'Murid ini boleh naik gred jika:',
    ],
    bullets: Object.keys(LEVER_LINE).filter((k) => num(counts[k]) > 0)
      .map((k) => `${num(counts[k])} murid: ${LEVER_LINE[k]}`),
    table: pro && top.length
      ? {
        head: ['Murid', 'Kelas', 'Markah', 'Tindakan'],
        rows: top.map((t) => [str(t.name), str(t.class_name), `${mark(t.final)} (${str(t.grade)} → ${str(t.next)})`, str(t.action)]),
      }
      : undefined,
    after: [
      'Seorang murid mungkin ada lebih daripada satu pilihan, jadi jumlah di atas boleh bertindih.',
      pro
        ? (near > top.length ? `Senarai penuh ${near} murid, mengikut kelas, ada di tab Peluang naik gred. Ia juga boleh dieksport ke CSV untuk guru penasihat.` : 'Senarai ini juga ada di tab Peluang naik gred, dan boleh dieksport ke CSV untuk guru penasihat.')
        : 'Nama murid dan tindakan khusus bagi setiap murid tersedia dalam Pelan Pro, di tab Peluang naik gred.',
      ...(num(p.advisors) > 0 ? [`${num(p.advisors)} guru penasihat juga menerima senarai murid unit masing-masing bulan ini, supaya tindakan tidak perlu dipanjangkan secara manual.`] : []),
      ...(p.confirmed === false ? ['Nota: rubrik PAJSK tahun ini belum disahkan oleh sekolah, jadi markah ialah anggaran.'] : []),
      'Lebih awal tindakan diambil, lebih ramai murid sempat naik gred sebelum markah dimuktamadkan pada hujung tahun.',
    ],
    cta: pro
      ? { label: 'Buka Peluang naik gred', url: `${base}/#/pajsk?tab=peluang` }
      : { label: 'Naik taraf ke Pelan Pro', url: `${base}/#/langganan` },
    tone: 'info',
    footer: `Laporan bulanan ini dihantar kepada pentadbir dan PK KokoHub ${school}. Untuk berhenti menerimanya, matikan "Laporan PAJSK bulanan" di halaman Tetapan.`,
  };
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
    case 'pajsk_digest':
      return digestDraft(n, base, school);
    case 'pajsk_digest_advisor':
      return advisorDraft(n, base, school);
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
  const footer = d.footer ?? `E-mel ini dihantar kepada pentadbir KokoHub ${school}. Ada soalan? Balas e-mel ini.`;
  return renderEmail(d, footer);
}

/** The shared KokoHub e-mail layout (HTML + plain text) for any draft. */
export function renderEmail(d: Draft, footer: string): RenderedEmail {
  const P = 'margin:0 0 12px;font-size:15px;line-height:1.55';
  const bullets = d.bullets?.length ? d.bullets : null;
  const after = d.after ?? [];

  const text = [
    d.greeting ?? 'Salam sejahtera Tuan/Puan,',
    '',
    ...(d.highlight ? [d.highlight, ''] : []),
    ...d.paragraphs.flatMap((x) => [x, '']),
    ...(bullets ? [...bullets.map((b) => `• ${b}`), ''] : []),
    ...(d.table ? [...d.table.rows.map((r, i) => `${i + 1}. ${r.join(' | ')}`), ''] : []),
    ...after.flatMap((x) => [x, '']),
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
<p style="margin:0 0 12px;font-size:15px;line-height:1.55">${escapeHtml(d.greeting ?? 'Salam sejahtera Tuan/Puan,')}</p>
${d.highlight ? `<p style="margin:0 0 14px;padding:12px 14px;background:#ecfdf5;border-left:4px solid #059669;border-radius:6px;font-size:15px;line-height:1.55;color:#065f46">${escapeHtml(d.highlight)}</p>` : ''}
${d.paragraphs.map((x) => `<p style="${P}">${escapeHtml(x)}</p>`).join('\n')}
${bullets ? `<ul style="margin:0 0 12px;padding-left:20px;font-size:15px;line-height:1.55">${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join('')}</ul>` : ''}
${d.table ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:4px 0 16px;font-size:13px;line-height:1.4">
<tr>${d.table.head.map((h) => `<th align="left" style="padding:6px 8px;background:#f1f5f9;border-bottom:1px solid #cbd5e1">${escapeHtml(h)}</th>`).join('')}</tr>
${d.table.rows.map((r) => `<tr>${r.map((c) => `<td valign="top" style="padding:6px 8px;border-bottom:1px solid #e2e8f0">${escapeHtml(c)}</td>`).join('')}</tr>`).join('\n')}
</table>` : ''}
${after.map((x) => `<p style="${P}">${escapeHtml(x)}</p>`).join('\n')}
<p style="margin:20px 0 8px"><a href="${escapeHtml(d.cta.url)}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:8px;font-size:15px">${escapeHtml(d.cta.label)}</a></p>
</td></tr>
<tr><td style="padding:16px 24px;border-top:1px solid #e2e8f0;color:#64748b;font-size:12px;line-height:1.5">${escapeHtml(footer)}</td></tr>
</table>
</td></tr>
</table>
</body></html>`;

  return { subject: d.subject, html, text };
}
