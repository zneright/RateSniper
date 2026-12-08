/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_URL?: string;
  readonly VITE_CAVOS_APP_ID?: string;
  readonly VITE_HORIZON_URL?: string;
  readonly VITE_USDC_ISSUER?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
