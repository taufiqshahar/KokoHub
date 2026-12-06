import { useEffect, useState } from 'react';
import { repo } from '../data';

// One lookup per signed-in session; reset on auth change (see App).
let cache: Promise<boolean> | null = null;

export function resetPlatformAdminCache() {
  cache = null;
}

/** UI hint only — the database enforces operator rights on every call. */
export function usePlatformAdmin(): boolean {
  const [isOperator, setIsOperator] = useState(false);
  useEffect(() => {
    let alive = true;
    cache ??= repo.isPlatformAdmin().catch(() => false);
    void cache.then((v) => { if (alive) setIsOperator(v); });
    return () => { alive = false; };
  }, []);
  return isOperator;
}
