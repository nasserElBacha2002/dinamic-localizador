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
  lintrk?: ((action: string, payload: Record<string, unknown>) => void) & { q?: unknown[] };
  _linkedin_data_partner_ids?: string[];
}
