// Copy an explicit list of public files into dist/. Anything not listed is never published.
// Unchanged files are left alone, so the local server isn't asked to reload all the pictures.
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { writeSitemap } from './sitemap.mjs';
writeSitemap();
const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const PUBLIC = ['index.html', 'admin.html', 'club-admin.html', 'robots.txt', 'sitemap.xml', 'css', 'js', 'pages', 'assets'];
mkdirSync(dist, { recursive: true });
const changed = (from) => {
  if (from.endsWith('.DS_Store')) return false;
  const a = statSync(from);
  const to = dist + from.slice(root.length);
  if (a.isDirectory() || !existsSync(to)) return true;
  const b = statSync(to);
  return a.size !== b.size || Math.trunc(a.mtimeMs) !== Math.trunc(b.mtimeMs);
};
for (const name of PUBLIC) cpSync(root + name, dist + name, { recursive: true, preserveTimestamps: true, filter: changed });
// Drop what no longer exists in the source, or was never meant to be public.
for (const file of readdirSync(dist, { recursive: true })) {
  if (!PUBLIC.includes(file.split(/[\\/]/)[0]) || file.endsWith('.DS_Store') || !existsSync(root + file)) rmSync(dist + file, { recursive: true, force: true });
}
