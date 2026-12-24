import { fileURLToPath, URL } from 'node:url';
import { loadEnv } from 'vite';
import { defineConfig, type Plugin } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';

/**
 * Mounts one of the `api/` functions during development.
 *
 * The same files that deploy as serverless functions, served here at the same
 * paths, so the genie's mind and the game's ears can be developed and tested
 * with `npm run dev` instead of only after a deployment. Keys are read from the
 * *server* process's environment — never `VITE_`-prefixed, never in the bundle.
 *
 * Imported lazily so a syntax error in a proxy cannot stop the dev server from
 * booting, and re-imported per request so edits take effect without a restart,
 * exactly like the rest of the dev experience.
 */
function apiProxy(name: string, load: () => Promise<{ default: Handler }>): Plugin {
  // Typed off the plugin's own hooks rather than off vite's internals: both
  // `configureServer` and `configurePreviewServer` are handed something with
  // these two members, and naming them here is what lets one function serve
  // both without importing types that move between vite majors.
  type Mountable = {
    middlewares: { use: (path: string, handler: Middleware) => unknown };
    config: { logger: { error: (message: string) => void } };
  };

  const mount = (server: Mountable): void => {
    server.middlewares.use(`/api/${name}`, (request, response, next) => {
      void load()
        .then((module) => module.default(request, response))
        .catch((error: unknown) => {
          server.config.logger.error(`[${name}-proxy] ${String(error)}`);
          next();
        });
    });
  };

  return {
    name: `${name}-proxy`,
    configureServer: mount,
    /**
     * **And in `preview` too, which is the rehearsal for the deployment.**
     * `vite preview` serves the production bundle — the thing that actually
     * ships — but it used to serve it with no `/api` at all, so the genie fell
     * back to scripted lines and the game kept Android's ears. A rehearsal that
     * silently drops the two pieces most likely to break on a real host is
     * worse than no rehearsal: it passes.
     */
    configurePreviewServer: mount,
  };
}

/** What connect hands a middleware. Kept loose on purpose: the `api/` files are
 * plain JavaScript Node handlers, and this is only the seam between them. */
type Middleware = (request: unknown, response: unknown, next: () => void) => void;

/** What the `api/` functions export: a plain Node request handler. */
type Handler = (request: unknown, response: unknown) => Promise<void>;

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


/**
 * Puts the keys from `.env` where the `api/` functions can read them.
 *
 * Vite reads `.env` for the *client*, and hands the bundle only what begins
 * with `VITE_`. Everything else it loads and keeps to itself — so a key sitting
 * in `.env` was invisible to the dev middleware, and the only way to run the
 * genie or the game's own ears was to write the key in front of the command
 * every single time. That is a fine way to try something once and a poor way to
 * work, and it is why a `.env` file looked broken.
 *
 * **These must never reach `define` or any `VITE_` name.** A key inlined into
 * the bundle is a published key, which is the whole reason the proxies exist.
 * This copies them into *this process's* environment and nowhere else.
 *
 * A variable already in the environment always wins, so a key written in front
 * of the command still overrides the file — which is how a one-off run with a
 * different key keeps working.
 */
function loadServerKeys(mode: string): void {
  const SERVER_ONLY = [
    'ANTHROPIC_API_KEY',
    'ELEVENLABS_API_KEY',
    'ELEVENLABS_API_KEY_BACKUP',
    'SCRIBE_MODEL',
  ];
  const env = loadEnv(mode, process.cwd(), '');
  for (const name of SERVER_ONLY) {
    const value = env[name];
    if (value && !process.env[name]) process.env[name] = value;
  }
}

/**
 * WebXR requires a secure context (https:// or localhost). Testing on a real
 * phone over the LAN therefore needs HTTPS, enabled by `npm run dev:https`
 * (which runs vite with `--mode https`).
 */
export default defineConfig(({ mode }) => {
  loadServerKeys(mode);
  return {
  plugins: [
    apiProxy('guide', () => import('./api/guide.js') as Promise<{ default: Handler }>),
    apiProxy('listen', () => import('./api/listen.js') as Promise<{ default: Handler }>),
    ...(mode === 'https' ? [basicSsl()] : []),
  ],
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
  };
});
