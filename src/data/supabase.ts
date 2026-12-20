// Everything that is specific to Supabase: sign-in (Supabase Auth), the old photo
// bucket (Supabase Storage) and where its Edge Functions live. The data itself goes
// through PostgrestRepo, which works with any PostgREST.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AuthProvider } from './auth';
import type { MediaClient } from './mediaClient';
import { toAppError, type AuthUser } from './repo';

const BUCKET = 'school-media';
const redirect = () => window.location.origin + window.location.pathname;
const toUser = (u?: { id: string; email?: string } | null): AuthUser | null => (u ? { id: u.id, email: u.email ?? '' } : null);

export function supabaseClient(url: string, anonKey: string): SupabaseClient {
  return createClient(url, anonKey, { auth: { persistSession: true, autoRefreshToken: true } });
}

export function supabaseAuth(db: SupabaseClient): AuthProvider {
  return {
    async currentUser() {
      return toUser((await db.auth.getSession()).data.session?.user);
    },
    async accessToken() {
      return (await db.auth.getSession()).data.session?.access_token ?? null;
    },
    onAuthChange(cb) {
      const { data } = db.auth.onAuthStateChange((_e, session) => cb(toUser(session?.user)));
      return () => data.subscription.unsubscribe();
    },
    async signInWithEmail(email) {
      const { error } = await db.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect() } });
      if (error) throw toAppError(error);
    },
    async signInWithGoogle() {
      const { error } = await db.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: redirect() } });
      if (error) throw toAppError(error);
    },
    async signOut() {
      await db.auth.signOut();
    },
  };
}

/** Photos in Supabase Storage (used until VITE_MEDIA_URL points at kokohub-media). */
export function supabaseStorageMedia(db: SupabaseClient): MediaClient {
  const cache = new Map<string, { url: string; exp: number }>();
  return {
    async upload(schoolId, kind, blob) {
      const ext = blob.type === 'image/png' ? 'png' : blob.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `${schoolId}/${kind}/${new Date().getFullYear()}/${crypto.randomUUID()}.${ext}`;
      const { error } = await db.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: false });
      if (error) throw toAppError(error);
      return path;
    },
    async url(path) {
      const hit = cache.get(path);
      if (hit && hit.exp > Date.now()) return hit.url;
      const { data, error } = await db.storage.from(BUCKET).createSignedUrl(path, 3600);
      if (error || !data) throw toAppError(error);
      cache.set(path, { url: data.signedUrl, exp: Date.now() + 50 * 60 * 1000 });
      return data.signedUrl;
    },
  };
}
