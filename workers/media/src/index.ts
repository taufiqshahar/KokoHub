// kokohub-media — photos in Cloudflare R2. See docs/MEDIA.md.
import { readConfig, type Env } from './env.ts';
import { handle } from './handler.ts';

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      const cfg = readConfig(env);
      return await handle(req, cfg, { bucket: env.MEDIA, fetch: (...a) => fetch(...a), now: () => Date.now() });
    } catch (e) {
      console.error(JSON.stringify({ msg: 'media request failed', error: e instanceof Error ? e.message : String(e) }));
      return new Response(JSON.stringify({ error: 'Perkhidmatan gambar tidak tersedia. Cuba lagi sebentar.' }), {
        status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
  },
};
