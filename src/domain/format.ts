// Malay-locale formatting used in UI and official PDF templates.

const MONTHS = [
  'JANUARI', 'FEBRUARI', 'MAC', 'APRIL', 'MEI', 'JUN',
  'JULAI', 'OGOS', 'SEPTEMBER', 'OKTOBER', 'NOVEMBER', 'DISEMBER',
];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mac', 'Apr', 'Mei', 'Jun', 'Jul', 'Ogo', 'Sep', 'Okt', 'Nov', 'Dis'];

/** Parses yyyy-mm-dd without timezone drift (Date('2026-10-21') is UTC midnight). */
export function parseISODate(iso: string): { y: number; m: number; d: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  return { y, m, d };
}

/** "21 OKTOBER 2026" */
export function formatDateLong(iso: string): string {
  const p = parseISODate(iso);
  if (!p) return iso;
  return `${p.d} ${MONTHS[p.m - 1]} ${p.y}`;
}

/** "21 Okt 2026" */
export function formatDateShort(iso: string): string {
  const p = parseISODate(iso);
  if (!p) return iso;
  return `${p.d} ${MONTHS_SHORT[p.m - 1]} ${p.y}`;
}

/** "10 OKTOBER 2026 – 11 OKTOBER 2026" or single date. */
export function formatDateRange(start: string, end?: string): string {
  if (!end || end === start) return formatDateLong(start);
  return `${formatDateLong(start)} – ${formatDateLong(end)}`;
}

/** "Okt 26" — chart axis label for a yyyy-mm key. */
export function formatMonthKey(key: string): string {
  const [y, m] = key.split('-');
  return `${MONTHS_SHORT[Number(m) - 1] ?? m} ${y?.slice(2)}`;
}

/** "14:30" → "2:30 PETANG" */
export function formatTime(hhmm?: string): string {
  if (!hhmm) return '';
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!match) return hhmm;
  const h = Number(match[1]);
  const min = match[2];
  const period = h < 12 ? 'PAGI' : h < 14 ? 'TENGAH HARI' : h < 19 ? 'PETANG' : 'MALAM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${min} ${period}`;
}

export function formatTimeRange(start?: string, end?: string): string {
  if (!start) return '';
  return end ? `${formatTime(start)} – ${formatTime(end)}` : formatTime(start);
}

export function formatPct(value: number | null, digits = 1): string {
  if (value === null || Number.isNaN(value)) return '–';
  const rounded = Number(value.toFixed(digits));
  return `${rounded}%`;
}

/** Normalises a name the way schools write it officially: upper case, single spaces. */
export function normalizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().toUpperCase();
}

export function initials(name: string): string {
  const words = name
    .replace(/\b(BIN|BINTI|BT|BTE|A\/L|A\/P|AL|AP)\b.*$/i, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase() || '?';
}

export function todayISO(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
