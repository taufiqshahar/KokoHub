// kokohub-auth: sign-in for KokoHub (Better Auth). See docs/AUTH.md.
import { Pool } from 'pg';
import { createAuth } from './auth.ts';
import { sendMagicLink } from './email.ts';
import { readConfig, type Env } from './env.ts';
import { handle } from './handler.ts';

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}

// Workers may not reuse a connection across requests: one small pool per request,
// closed after the response. Hyperdrive keeps the real connections warm.
const pool = (env: Env) => {
  if (!env.HYPERDRIVE) throw new Error('Missing Hyperdrive binding HYPERDRIVE');
  return new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
};

const unavailable = () =>
  new Response(JSON.stringify({ error: 'Perkhidmatan log masuk tidak tersedia. Cuba lagi sebentar.' }), {
    status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });

const log = (msg: string, extra: Record<string, unknown> = {}) => console.log(JSON.stringify({ msg, ...extra }));

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    let db: Pool | undefined;
    try {
      const cfg = readConfig(env);
      return await handle(req, cfg, () => {
        db = pool(env);
        return createAuth(cfg, { pool: db, sendMagicLink: sendMagicLink(cfg.email) });
      });
    } catch (e) {
      console.error(JSON.stringify({ msg: 'auth request failed', error: e instanceof Error ? e.message : String(e) }));
      return unavailable();
    } finally {
      if (db) ctx.waitUntil(db.end());
    }
  },

  /** Daily: delete expired sessions, sign-in links and rate-limit counters. */
  async scheduled(_c: unknown, env: Env): Promise<void> {
    const db = pool(env);
    try {
      const { rows } = await db.query<{ purged: unknown }>('select auth.purge_expired() as purged');
      log('auth purge', { purged: rows[0]?.purged });
    } finally {
      await db.end();
    }
  },
};
