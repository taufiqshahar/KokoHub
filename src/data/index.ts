import type { Repo } from './repo';
import { DemoRepo } from './demoRepo';
import { SupabaseRepo } from './supabaseRepo';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const media = (import.meta.env.VITE_MEDIA_URL as string | undefined) || undefined;
const forceDemo = new URLSearchParams(window.location.search).has('demo');

/** Single repository instance for the app. Demo when unconfigured or `?demo`. */
export const repo: Repo = url && key && !forceDemo ? new SupabaseRepo(url, key, media) : new DemoRepo();

export * from './repo';
