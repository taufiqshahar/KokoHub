// Object keys: {school_id}/{kind}/{yyyy}/{uuid}.{ext} — the same layout the app used in
// Supabase Storage, so stored paths stay valid when the files are copied across.
export const KINDS = ['meetings', 'programs', 'students', 'logo'] as const;
export type Kind = (typeof KINDS)[number];

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const UUID_RE = new RegExp(`^${UUID}$`);
const KEY_RE = new RegExp(`^(${UUID})/(${KINDS.join('|')})/(\\d{4})/${UUID}\\.(jpg|png|webp)$`);

export const isUuid = (s: string) => UUID_RE.test(s);
export const isKind = (s: string): s is Kind => (KINDS as readonly string[]).includes(s);

/** The school a key belongs to, or null if the key is not one this Worker issues. */
export function schoolOf(key: string): string | null {
  return KEY_RE.exec(key)?.[1] ?? null;
}

export const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' } as const;
export type ImageType = keyof typeof TYPES;

/** The image type the bytes really are (the declared Content-Type is not trusted). */
export function sniff(b: Uint8Array): ImageType | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png';
  if (b.length >= 12 && String.fromCharCode(...b.subarray(0, 4)) === 'RIFF' && String.fromCharCode(...b.subarray(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

export function newKey(school: string, kind: Kind, type: ImageType, now: Date, id: string = crypto.randomUUID()): string {
  return `${school}/${kind}/${now.getUTCFullYear()}/${id}.${TYPES[type]}`;
}
