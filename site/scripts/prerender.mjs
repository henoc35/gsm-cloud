// Build-time prerender: one static HTML file per page and per language, plus sitemap.xml and robots.txt.
// No dependency: react-dom/server (renderToString) through the SSR bundle built by Vite.
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const ssrDir = join(root, 'dist-ssr');

const { render, config, siteUrl, indexedPages, langs, pathFor } = await import(
  pathToFileURL(join(ssrDir, 'entry-server.js')).href
);
const template = await readFile(join(dist, 'index.html'), 'utf8');

const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function head({ title, description, locale, lang, page, url }) {
  const ogImage = `${siteUrl}/og-image.png`;
  const tags = [
    `<title>${esc(title)}</title>`,
    `<meta name="description" content="${esc(description)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(config.productName)}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:locale" content="${locale}" />`,
    `<meta property="og:image" content="${ogImage}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
  ];
  if (url) {
    tags.push(`<link rel="canonical" href="${url}" />`, `<meta property="og:url" content="${url}" />`);
    for (const l of langs) tags.push(`<link rel="alternate" hreflang="${l}" href="${siteUrl}${pathFor(page, l)}" />`);
    tags.push(`<link rel="alternate" hreflang="x-default" href="${siteUrl}${pathFor(page, 'fr')}" />`);
  } else {
    tags.push(`<meta name="robots" content="noindex" />`);
  }
  return tags.join('\n    ');
}

async function writePage(file, page, lang, url) {
  const r = render(page, lang);
  const html = template
    .replaceAll('__LANG__', lang)
    .replace('<!--head-->', head({ ...r, lang, page, url }))
    .replace('__PAGE__', page)
    .replace('<!--app-->', r.html);
  const out = join(dist, file);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, html);
  return file;
}

const written = [];
const sitemap = [];
for (const lang of langs) {
  for (const page of indexedPages) {
    const p = pathFor(page, lang);
    const url = `${siteUrl}${p}`;
    written.push(await writePage(join(p, 'index.html'), page, lang, url));
    sitemap.push({ url, page });
  }
}
written.push(await writePage('404.html', 'notFound', 'fr', null));
written.push(await writePage('en/404.html', 'notFound', 'en', null));

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...sitemap.map(({ url, page }) =>
    [
      '  <url>',
      `    <loc>${url}</loc>`,
      ...langs.map((l) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${siteUrl}${pathFor(page, l)}"/>`),
      '  </url>',
    ].join('\n'),
  ),
  '</urlset>',
  '',
].join('\n');
await writeFile(join(dist, 'sitemap.xml'), xml);

// robots.txt: template in public/, the sitemap address follows the domain in src/config.ts.
const robots = (await readFile(join(dist, 'robots.txt'), 'utf8')).replace('__SITE_URL__', siteUrl);
await writeFile(join(dist, 'robots.txt'), robots);

await rm(ssrDir, { recursive: true, force: true });
console.log(`Prérendu : ${written.length} pages HTML, sitemap.xml (${sitemap.length} URL), robots.txt`);
