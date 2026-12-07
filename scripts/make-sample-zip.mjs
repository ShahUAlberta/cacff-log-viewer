// Builds samples/claude-ai-export-sample.zip from the fake conversations file.
import { readFileSync, writeFileSync } from 'node:fs';
import { zipSync, strToU8 } from 'fflate';

const conversations = readFileSync(new URL('../samples/claude-ai-conversations.json', import.meta.url));
const zip = zipSync({
  'conversations.json': new Uint8Array(conversations),
  'users.json': strToU8(JSON.stringify([{ uuid: 'sample-account', full_name: 'Sample User' }], null, 2)),
  'projects.json': strToU8('[]'),
}, { mtime: new Date('2026-12-01T00:00:00Z') });
writeFileSync(new URL('../samples/claude-ai-export-sample.zip', import.meta.url), zip);
console.log('Wrote samples/claude-ai-export-sample.zip');
