// First-time local setup: random admin password + session secret, then the local database.
import { existsSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
if (!existsSync('.dev.vars')) {
  writeFileSync('.dev.vars', [
    `ADMIN_PASSWORD=${randomBytes(12).toString('base64url')}`,
    `SESSION_SECRET=${randomBytes(32).toString('hex')}`,
    'DEMO_PAYMENTS=1', 'SUMUP_API_KEY=', 'SUMUP_MERCHANT_CODE=', ''].join('\n'), { mode: 0o600 });
  console.log('Created backend/.dev.vars. Your admin password is in that file.');
}
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'DB', '--local'], { stdio: 'inherit', env: { ...process.env, CI: '1' } });
