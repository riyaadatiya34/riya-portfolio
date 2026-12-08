# Riya Adatiya — Portfolio

Single-page portfolio for Riya Adatiya (B.Tech Artificial Intelligence), built with
[Astro](https://astro.build) as a static site. Brown/beige technical-editorial design; no UI
framework and no runtime dependencies beyond self-hosted fonts.

## Commands

| Command                | Action                                      |
| ---------------------- | ------------------------------------------- |
| `npm install`          | Install dependencies                        |
| `npm run dev`          | Dev server at `http://localhost:4321`       |
| `npm run build`        | Production build to `dist/`                 |
| `npm run preview`      | Preview the production build                |
| `npm run check`        | Type-check `.astro`/`.ts` + content schemas |
| `npm run format`       | Format with Prettier                        |
| `npm run format:check` | Verify formatting                           |

## Structure

```
src/
  config/site.ts         name, role, email, social links (null until provided), form fallback
  content.config.ts      content schemas
  content/               projects/*.md, skills.json, education.json, certifications.json
  lib/                   content helpers, contrast helpers, contact configuration
  styles/                tokens.css, global.css, typography.css, sand.css
  scripts/               sand.ts (scroll animation), contact.ts (copy email + form)
  components/            sections and design-system components
  layouts/BaseLayout.astro
  pages/                 index (the portfolio), styleguide (internal reference, noindex)
```

## Content rules

- Only confirmed information. Unknown values stay `null`/empty — never invented.
- Projects keep `implemented` and `proposed` separate; `implemented` is filled only after
  verification.
- `draft: true` entries (currently **Midas**) are never rendered publicly.
- The phone number is intentionally not stored.
- LinkedIn / GitHub render only once genuine `https://` URLs are set in `src/config/site.ts`.

## Environment

Copy `.env.example` → `.env` (or set the variables in the hosting dashboard). Both are read at
**build time**, so rebuild after changing them.

| Variable              | Purpose                                                                            |
| --------------------- | ---------------------------------------------------------------------------------- |
| `SITE_URL`            | Production URL, no trailing slash. Enables canonical links and the sitemap.        |
| `PUBLIC_FORMSPREE_ID` | Formspree form ID. The contact form is rendered only when this is a valid form ID. |

### Contact form (Formspree)

1. Create a Formspree account (verify its email address) and create a form at
   [formspree.io](https://formspree.io). Forms created there need no separate activation.
2. Copy the form ID — the part after `/f/` in the endpoint `https://formspree.io/f/<id>` shown in
   the form's Integration tab — into `PUBLIC_FORMSPREE_ID`. As a fallback, a form ID or full
   endpoint URL can be set in `site.contactForm.endpoint`. The ID is public, not a secret.
3. Rebuild and send a real test message to confirm delivery.

Behaviour:

- **No valid ID:** the Contact section shows direct channels only (email, social links when
  set, availability). No form is rendered.
- **With JavaScript:** fields are validated inline and the message is sent in the background
  (`Accept: application/json`); success, errors and network failures are announced.
- **Without JavaScript:** a normal HTML POST to Formspree, after which Formspree shows its own
  thank-you page (custom redirects are a paid Formspree feature).
- Fields: `name`, `email` (Formspree uses it as the Reply-To), `message`; a fixed `subject`; and
  the `_gotcha` honeypot, which Formspree uses to silently drop spam.
- Formspree's reCAPTCHA setting (Form → Settings → Spam protection) may interfere with
  background submissions; if real submissions fail, check that setting first.

## Scroll animation

"Formed by the wind" (`src/scripts/sand.ts` + `src/styles/sand.css`): elements opt in with
`data-sand="text|heading|card|row|diagram"`. Content is only hidden when the effect can run
(JS on, IntersectionObserver available, no reduced-motion preference) and is revealed by a 3s
failsafe if the script never starts.
