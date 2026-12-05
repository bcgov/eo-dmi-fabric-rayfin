#!/usr/bin/env node
// Adds the hosted app's origin to services.auth.allowedRedirectUris in
// rayfin/rayfin.yml, for a deployment from a fresh checkout (CI).
//
// `rayfin up` sends allowedRedirectUris from rayfin.yml to the app before it
// uploads the static app, and only adds the hosted origin after a successful
// upload. The committed file leaves that origin out (it names the deployment's
// host), so without this a CI deployment would briefly drop the hosted app's
// sign-in origin, and keep it dropped if the upload is skipped or fails.
// Never commit the result.
// Usage: node scripts/add-redirect-origin.mjs <hosted app URL> [rayfin.yml path]
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** The file's text with `origin` in the allowedRedirectUris list, and whether it changed. */
export function addRedirectOrigin(text, origin) {
  const lines = text.split('\n');
  const header = lines.findIndex((line) => /^\s*allowedRedirectUris:\s*$/u.test(line));
  if (header === -1) throw new Error('rayfin.yml has no allowedRedirectUris list.');
  const headerIndent = lines[header].search(/\S/u);
  let lastItem = -1;
  let itemIndent = headerIndent + 2;
  for (let index = header + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (line.search(/\S/u) <= headerIndent) break;
    const item = /^(\s*)-\s+(.+?)\s*$/u.exec(line);
    if (!item) break;
    if (item[2].replace(/^["']|["']$/gu, '').replace(/\/+$/u, '') === origin) return { text, changed: false };
    lastItem = index;
    itemIndent = item[1].length;
  }
  const insertAt = lastItem === -1 ? header + 1 : lastItem + 1;
  lines.splice(insertAt, 0, `${' '.repeat(itemIndent)}- ${origin}`);
  return { text: lines.join('\n'), changed: true };
}

function main() {
  const [url, file = 'rayfin/rayfin.yml'] = process.argv.slice(2);
  if (!url) {
    console.error('Usage: node scripts/add-redirect-origin.mjs <hosted app URL> [rayfin.yml path]');
    process.exit(2);
  }
  let origin;
  try {
    origin = new URL(url).origin;
  } catch {
    console.error('::error::The hosted app URL is not a valid URL.');
    process.exit(1);
  }
  if (!origin.startsWith('https://')) {
    console.error('::error::The hosted app URL must use https.');
    process.exit(1);
  }
  const { text, changed } = addRedirectOrigin(readFileSync(file, 'utf8'), origin);
  if (changed) writeFileSync(file, text);
  // The origin itself isn't printed: logs of a public repository are public.
  console.log(changed ? 'Added the hosted origin to allowedRedirectUris.' : 'The hosted origin is already in allowedRedirectUris.');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
