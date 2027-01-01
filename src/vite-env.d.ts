/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Short hash of the commit the page was built from (`vite.config.ts`); empty
   * outside a checkout. */
  readonly VITE_COMMIT: string;
}

declare module "*.md?html" {
  const html: string;
  export default html;
}
