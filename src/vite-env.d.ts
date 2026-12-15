/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Backend proxy that talks to Claude. Never an API key — see docs/AI.md. */
  readonly VITE_AI_PROXY_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
