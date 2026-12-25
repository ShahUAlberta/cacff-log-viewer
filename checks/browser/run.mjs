/** Runs every browser check, one after the other. Build first: npm run build */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BUILT_FILE } from './lib.mjs';

if (!existsSync(BUILT_FILE)) {
  console.error('Build the app first: npm run build');
  process.exit(1);
}
let failed = 0;
for (const name of ['features', 'privacy', 'safety', 'french', 'accessibility']) {
  const r = spawnSync(process.execPath, [fileURLToPath(new URL(`./${name}.mjs`, import.meta.url))], { stdio: 'inherit' });
  if (r.status !== 0) failed++;
}
console.log(failed ? `${failed} browser check files failed.` : 'All browser checks passed.');
process.exit(failed ? 1 : 0);
