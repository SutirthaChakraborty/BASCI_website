// Send the staff password in .dev.vars to the live site. The password itself is never shown.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const value = (readFileSync('.dev.vars', 'utf8').match(/^ADMIN_PASSWORD=(.*)$/m)?.[1] ?? '').trim().replace(/^(["'])(.*)\1$/, '$2');
if (value.length < 12) {
  console.log(`\nNot sent. The password in backend/.dev.vars has ${value.length} characters and needs at least 12.\nMake it longer, save the file, then run this again.\n`);
  process.exit(1);
}
const run = spawnSync('npx', ['wrangler', 'secret', 'put', 'ADMIN_PASSWORD'], { input: value, encoding: 'utf8', env: { ...process.env, WRANGLER_HIDE_BANNER: 'true' } });
if (run.status !== 0) { console.log(`\nNot sent. Cloudflare said:\n${run.stdout}${run.stderr}`); process.exit(1); }
console.log('\nDone. The live site has the new staff password. It can take a minute to start working.\n');
