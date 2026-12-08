// @ts-check
import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

/**
 * The production URL is not decided yet. Set SITE_URL (see .env.example) once
 * the domain is known; canonical URLs, og:image and the sitemap need it.
 */
const site = process.env.SITE_URL || undefined;

/**
 * Development-only routes. The style guide is an internal reference (it shows
 * content-model counts such as withheld projects), so it is served by
 * `astro dev` at /styleguide and never included in a production build.
 * @type {import('astro').AstroIntegration}
 */
const devOnlyRoutes = {
  name: 'dev-only-routes',
  hooks: {
    'astro:config:setup': ({ command, injectRoute }) => {
      if (command === 'dev') {
        injectRoute({ pattern: '/styleguide', entrypoint: './src/dev/styleguide.astro' });
      }
    },
  },
};

export default defineConfig({
  site,
  integrations: [
    devOnlyRoutes,
    ...(site
      ? [sitemap({ filter: (page) => !/\/(404|styleguide)\/?$/.test(new URL(page).pathname) })]
      : []),
  ],
  build: {
    // All CSS is small (~10 KB gzipped) and the site is one page plus a 404:
    // inlining removes the render-blocking stylesheet requests.
    inlineStylesheets: 'always',
  },
});
