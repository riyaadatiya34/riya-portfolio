/**
 * Central site configuration.
 *
 * Only confirmed information belongs here. Values that are not yet provided are
 * `null` and components must render nothing (or a clearly-labelled placeholder
 * in development) for them — never an invented URL.
 */
export const site = {
  name: 'Riya Adatiya',
  role: 'Artificial Intelligence Student · Aspiring Software Developer',
  /** Home-page <title>: kept under ~60 characters so search results don't truncate it. */
  title: 'Riya Adatiya — AI Student & Aspiring Software Developer',
  description:
    'Portfolio of Riya Adatiya, a B.Tech Artificial Intelligence student at Parul Institute of Technology seeking internships and roles in AI and software development.',
  locale: 'en',
  themeColor: '#F2EBDD',

  /**
   * Launch switch (M9). While false, every page carries `noindex` and robots.txt
   * advertises no sitemap. Flip to true only when launch is approved.
   */
  launched: false as boolean,

  contact: {
    email: 'riyaadatiya34@gmail.com',
    // Phone number intentionally omitted: not approved for public display.
  },

  profile: {
    /**
     * Personal statement in Riya's own words. Unpublished until she provides it:
     * the About section renders only confirmed facts while this is null.
     */
    statement: null as string | null,
  },

  social: {
    linkedin: 'https://www.linkedin.com/in/riya-adatiya-063738289/' as string | null,
    github: 'https://github.com/riyaadatiya34' as string | null,
  },

  contactForm: {
    provider: 'formspree' as const,
    /**
     * Fallback Formspree form ID or https://formspree.io/f/{id} URL. The
     * PUBLIC_FORMSPREE_ID env var takes precedence. While neither is valid the
     * contact section shows direct channels only — never a non-working form.
     */
    endpoint: null as string | null,
  },
} as const;

export type SiteConfig = typeof site;
