/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_OPERATIONS_APP_URL?: string;
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
}
