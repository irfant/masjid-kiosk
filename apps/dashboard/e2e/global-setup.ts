import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Builds the TV page (apps/screen/dist) once per run: the dashboard's /preview/<id>/tv and the hub
 * agent started by full-flow.spec both serve it. The phone page (apps/phone/dist) is built when it is
 * missing: the dashboard's /preview/<id>/m/ and the hub's /m/ serve it. (After changing apps/phone,
 * rebuild it: corepack pnpm@9.15.0 --filter @masjid/phone build.)
 */
export default function globalSetup() {
  const screen = fileURLToPath(new URL('../../screen/', import.meta.url));
  execFileSync(process.execPath, ['build.mjs'], { cwd: screen, stdio: 'pipe' });
  const phone = fileURLToPath(new URL('../../phone/', import.meta.url));
  if (!existsSync(`${phone}dist/index.html`)) execFileSync(process.execPath, ['build.mjs'], { cwd: phone, stdio: 'pipe' });
}
