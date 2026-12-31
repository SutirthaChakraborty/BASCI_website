// Write sitemap.xml from the pages themselves, so a new page is never forgotten. Runs with every build.
// A page is listed at its canonical address unless it is marked noindex. Its date is the day the file last changed in git.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../../', import.meta.url));
const git = (...args) => { try { return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
/** No date is better than a wrong one: search engines stop trusting dates that aren't true. */
const changed = (file) => {
  const edits = git('status', '--porcelain', '--', file);
  if (edits === null) return null;
  return edits ? new Date().toISOString().slice(0, 10) : git('log', '-1', '--format=%cs', '--', file) || null;
};
export function sitemap() {
  const files = ['index.html', ...readdirSync(root + 'pages').filter((f) => f.endsWith('.html')).sort().map((f) => 'pages/' + f)];
  const urls = files.flatMap((file) => {
    const html = readFileSync(root + file, 'utf8');
    if (/<meta name="robots" content="[^"]*noindex/.test(html)) return [];
    const loc = html.match(/<link rel="canonical" href="([^"]+)"/)?.[1];
    if (!loc) throw new Error(`${file} needs a canonical address, or noindex, before the site can be published`);
    const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
    const date = changed(file);
    return [`  <url>\n    <loc>${loc}</loc>\n${date ? `    <lastmod>${date}</lastmod>\n` : ''}${image && !image.includes('/crest') ? `    <image:image><image:loc>${image}</image:loc></image:image>\n` : ''}  </url>\n`];
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join('')}</urlset>\n`;
}
export function writeSitemap() {
  const xml = sitemap();
  if (readFileSync(root + 'sitemap.xml', 'utf8') !== xml) writeFileSync(root + 'sitemap.xml', xml);
}
