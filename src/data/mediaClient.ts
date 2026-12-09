// Photos through the kokohub-media Worker (Cloudflare R2) instead of Supabase Storage.
// Used when VITE_MEDIA_URL is set; stored paths are the same in both, so switching is
// a matter of copying the files (docs/MEDIA.md).
import { AppError, type ImageKind } from './repo';

export interface MediaClient {
  upload(schoolId: string, kind: ImageKind, blob: Blob): Promise<string>;
  url(path: string): Promise<string>;
}

const REFRESH_EARLY_MS = 5 * 60_000;

export function createMediaClient(
  baseUrl: string,
  token: () => Promise<string | null>,
  fetchFn: typeof fetch = (...a) => fetch(...a),
  now: () => number = () => Date.now(),
): MediaClient {
  const base = baseUrl.replace(/\/+$/, '');
  const cache = new Map<string, { url: string; until: number }>();
  const inflight = new Map<string, Promise<string>>();

  async function call(path: string, init: RequestInit): Promise<Record<string, unknown>> {
    const t = await token();
    if (!t) throw new AppError('Sesi tamat. Sila log masuk semula.', 'auth');
    let res: Response;
    try {
      res = await fetchFn(base + path, { ...init, headers: { ...init.headers, Authorization: `Bearer ${t}` } });
    } catch {
      throw new AppError('Tiada sambungan internet. Cuba lagi.', 'network');
    }
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      const msg = typeof body.error === 'string' ? body.error : 'Gambar tidak dapat diproses. Cuba lagi.';
      throw new AppError(msg, res.status === 402 ? 'subscription' : res.status === 401 ? 'auth' : String(res.status));
    }
    return body;
  }

  return {
    async upload(schoolId, kind, blob) {
      const q = new URLSearchParams({ school: schoolId, kind });
      const body = await call(`/upload?${q}`, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type } });
      if (typeof body.path !== 'string') throw new AppError('Jawapan pelayan gambar tidak sah.');
      return body.path;
    },

    async url(path) {
      const hit = cache.get(path);
      if (hit && hit.until > now()) return hit.url;
      const pending = inflight.get(path);
      if (pending) return pending;
      const p = call('/sign', { method: 'POST', body: JSON.stringify({ path }), headers: { 'Content-Type': 'application/json' } })
        .then((body) => {
          if (typeof body.url !== 'string' || typeof body.expiresAt !== 'string') throw new AppError('Jawapan pelayan gambar tidak sah.');
          cache.set(path, { url: body.url, until: Date.parse(body.expiresAt) - REFRESH_EARLY_MS });
          return body.url;
        })
        .finally(() => inflight.delete(path));
      inflight.set(path, p);
      return p;
    },
  };
}
