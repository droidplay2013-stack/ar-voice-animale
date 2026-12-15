import { fileURLToPath, URL } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

/**
 * Mounts the guide proxy during development.
 *
 * The same `api/guide.js` that deploys as a serverless function, served here at
 * the same path, so the AI genie can be developed and tested with `npm run dev`
 * instead of only after a deployment. The key is read from the *server*
 * process's environment — never `VITE_`-prefixed, never in the bundle.
 *
 * Imported lazily so a syntax error in the proxy cannot stop the dev server
 * from booting, and re-imported per request so edits take effect without a
 * restart, exactly like the rest of the dev experience.
 */
function guideProxy(): Plugin {
  return {
    name: 'guide-proxy',
    configureServer(server) {
      server.middlewares.use('/api/guide', (request, response, next) => {
        void import('./api/guide.js')
          .then((module) => module.default(request, response))
          .catch((error: unknown) => {
            server.config.logger.error(`[guide-proxy] ${String(error)}`);
            next();
          });
      });
    },
  };
}

/**
 * WebXR requires a secure context (https:// or localhost). Testing on a real
 * phone over the LAN therefore needs HTTPS, enabled by `npm run dev:https`
 * (which runs vite with `--mode https`).
 */
export default defineConfig(({ mode }) => ({
  plugins: [guideProxy(), ...(mode === 'https' ? [basicSsl()] : [])],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: true, // expose on the LAN so a phone can reach the dev server
    port: 5173,
  },
  build: {
    target: 'es2022',
    sourcemap: true,
    // The dog GLB (phase 4) must stay a separate file, never inlined as base64.
    assetsInlineLimit: 0,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
    restoreMocks: true,
  },
}));
