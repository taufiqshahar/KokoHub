import type { Repo } from './repo';
import { AppError } from './repo';
import { betterAuth } from './betterAuth';
import { DemoRepo } from './demoRepo';
import { createMediaClient, type MediaClient } from './mediaClient';
import { PostgrestRepo } from './postgrestRepo';
import { supabaseAuth, supabaseClient, supabaseStorageMedia } from './supabase';

const env = (k: string) => ((import.meta.env as Record<string, string | undefined>)[k] || '').trim() || undefined;

// Today: Supabase (data, sign-in, Edge Functions).
const url = env('VITE_SUPABASE_URL');
const key = env('VITE_SUPABASE_ANON_KEY');
// Target: any PostgREST (Neon Data API) + the kokohub-auth Worker. Set both to switch.
const dbUrl = env('VITE_DB_REST_URL');
/** Origin of the kokohub-auth Worker, when sign-in goes through it. */
export const authUrl = env('VITE_AUTH_URL');
const functionsUrl = env('VITE_FUNCTIONS_URL');
const mediaUrl = env('VITE_MEDIA_URL');
const forceDemo = new URLSearchParams(window.location.search).has('demo');

if (!!dbUrl !== !!authUrl) {
  // Half a configuration would quietly mix two backends: refuse to start instead.
  throw new Error('Set both VITE_DB_REST_URL and VITE_AUTH_URL, or neither.');
}

const noMedia: MediaClient = {
  upload: () => Promise.reject(new AppError('Simpanan gambar belum dikonfigurasi (VITE_MEDIA_URL).', 'config')),
  url: () => Promise.reject(new AppError('Simpanan gambar belum dikonfigurasi (VITE_MEDIA_URL).', 'config')),
};

function supabaseRepo(url: string, key: string): Repo {
  const client = supabaseClient(url, key);
  const auth = supabaseAuth(client);
  return new PostgrestRepo({
    restUrl: `${url}/rest/v1`,
    functionsUrl: `${url}/functions/v1`,
    headers: { apikey: key },
    anonToken: key,
    auth,
    // Photos: the kokohub-media Worker (R2) when configured, else Supabase Storage.
    media: mediaUrl ? createMediaClient(mediaUrl, () => auth.accessToken()) : supabaseStorageMedia(client),
  });
}

function portableRepo(dbUrl: string, authUrl: string): Repo {
  const auth = betterAuth({ authUrl });
  return new PostgrestRepo({
    restUrl: dbUrl,
    functionsUrl: functionsUrl ?? '',
    auth,
    media: mediaUrl ? createMediaClient(mediaUrl, () => auth.accessToken()) : noMedia,
  });
}

/** Single repository instance for the app. Demo when unconfigured or `?demo`. */
export const repo: Repo = forceDemo
  ? new DemoRepo()
  : dbUrl && authUrl
    ? portableRepo(dbUrl, authUrl)
    : url && key
      ? supabaseRepo(url, key)
      : new DemoRepo();

export * from './repo';
