/**
 * Contact configuration helpers (M6).
 *
 * The contact form is shown ONLY when a valid Formspree endpoint resolves.
 * Sources, in order:
 *   1. PUBLIC_FORMSPREE_ID (build-time env var) — a form ID, e.g. "abcd1234".
 *   2. site.contactForm.endpoint — a form ID or a full https://formspree.io/f/{id} URL.
 * A Formspree form ID is a public endpoint identifier (it appears in the page's
 * HTML), not a secret.
 */
import { site } from '@/config/site';

const FORM_ID = /^[A-Za-z0-9]{4,40}$/;
const FORM_URL = /^https:\/\/formspree\.io\/f\/([A-Za-z0-9]{4,40})$/;

const toEndpoint = (value: string | null | undefined, source: string): string | null => {
  const v = value?.trim();
  if (!v) return null;
  if (FORM_ID.test(v)) return `https://formspree.io/f/${v}`;
  const match = FORM_URL.exec(v);
  if (match) return `https://formspree.io/f/${match[1]}`;
  // Misconfigured: never render a form that cannot work.
  console.warn(`[contact] Ignoring invalid Formspree value in ${source}: "${v}"`);
  return null;
};

/** The Formspree endpoint URL, or null when the form must not be shown. */
export function resolveFormEndpoint(): string | null {
  return (
    toEndpoint(import.meta.env.PUBLIC_FORMSPREE_ID, 'PUBLIC_FORMSPREE_ID') ??
    toEndpoint(site.contactForm.endpoint, 'site.contactForm.endpoint')
  );
}

/** Only genuine absolute https URLs are rendered as social links. */
export function isHttpsUrl(value: string | null | undefined): value is string {
  if (!value) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}
