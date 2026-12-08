/// <reference types="astro/client" />

interface ImportMetaEnv {
  /** Production URL (no trailing slash); enables canonical links and the sitemap. */
  readonly SITE_URL?: string;
  /** Formspree form ID; the contact form renders only when this (or site.contactForm.endpoint) is valid. */
  readonly PUBLIC_FORMSPREE_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
