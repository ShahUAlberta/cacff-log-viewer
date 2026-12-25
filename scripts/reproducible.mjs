/**
 * Builds the app twice and checks that both builds are the same, byte for byte.
 *
 * This is what lets anyone rebuild a release and compare its fingerprint with the published one.
 * If two builds from the same source differ, a fingerprint proves nothing.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';

const FILES = ['dist/cacff-log-viewer.html', 'dist/index.html', 'dist/verify.html'];
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function build() {
  rmSync('dist', { recursive: true, force: true });
  execFileSync(npm, ['run', 'build'], { stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' });
  return FILES.map((f) => createHash('sha256').update(readFileSync(f)).digest('hex'));
}

const first = build();
const second = build();
let same = true;
FILES.forEach((f, i) => {
  const ok = first[i] === second[i];
  if (!ok) same = false;
  console.log(`${ok ? 'same     ' : 'DIFFERENT'}  ${f}  ${first[i]}${ok ? '' : `  then ${second[i]}`}`);
});
if (!same) {
  console.error('The two builds are not the same. A fingerprint would not prove anything.');
  process.exit(1);
}
console.log('Build is reproducible: two builds from the same source are identical.');
