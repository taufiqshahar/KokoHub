import type { Repo } from './repo';
import { DemoRepo } from './demoRepo';
import { createMediaClient } from './mediaClient';
import { PostgrestRepo } from './postgrestRepo';
import { supabaseAuth, supabaseClient, supabaseStorageMedia } from './supabase';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const mediaUrl = (import.meta.env.VITE_MEDIA_URL as string | undefined) || undefined;
const forceDemo = new URLSearchParams(window.location.search).has('demo');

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

/** Single repository instance for the app. Demo when unconfigured or `?demo`. */
export const repo: Repo = url && key && !forceDemo ? supabaseRepo(url, key) : new DemoRepo();

export * from './repo';
