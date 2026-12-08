/**
 * robots.txt, generated at build time.
 *
 * Before launch (site.launched === false) crawling stays ALLOWED on purpose:
 * every page carries <meta name="robots" content="noindex">, and search engines
 * can only honour that tag on pages they are allowed to fetch. Blocking with
 * "Disallow: /" could leave bare URLs indexed if anything links to the site.
 * No sitemap is advertised until launch, and only when SITE_URL is known.
 */
import type { APIRoute } from 'astro';
import { site } from '@/config/site';

export const GET: APIRoute = ({ site: origin }) => {
  const lines = ['User-agent: *', 'Allow: /'];
  if (site.launched && origin) {
    lines.push('', `Sitemap: ${new URL('sitemap-index.xml', origin).href}`);
  }
  return new Response(`${lines.join('\n')}\n`, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
