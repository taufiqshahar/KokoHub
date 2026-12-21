/// <reference types="vitest/config" />
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { headersFile, securityHeaders, type BuildEnv } from './scripts/build/securityHeaders.ts';

// dist/_headers for Cloudflare: the CSP lists exactly the servers this build uses.
function cloudflareHeaders(env: BuildEnv): Plugin {
  return {
    name: 'kokohub-headers',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: '_headers', source: headersFile(env) });
    },
  };
}

export default defineConfig(({ mode }) => {
  // Same values the app reads (.env files, then the process environment).
  const env: BuildEnv = loadEnv(mode, '.', 'VITE_');
  return {
    plugins: [react(), cloudflareHeaders(env)],
    // `vite preview` (and so the E2E suite) runs under the production policy. The dev
    // server does not: its hot reload needs inline scripts.
    preview: { headers: securityHeaders(env) },
    test: { environment: 'node', include: ['src/**/*.test.ts', 'workers/**/*.test.ts', 'scripts/**/*.test.ts'] },
  };
});
