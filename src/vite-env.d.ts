/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_EMBEDDED_PHOTO_WORKER?: string;
  readonly VITE_EMBEDDED_MEASURE_WORKER?: string;
  readonly VITE_APPROVED_MODEL?: string;
  readonly VITE_APPROVED_RESEARCH?: string;
}
