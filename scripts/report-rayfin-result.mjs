#!/usr/bin/env node
// Reports a `rayfin up --json` result in a GitHub Actions log without publishing
// the deployment's identifiers. The JSON names the workspace, item, API URL,
// publishable key and hosting URL, and logs of a public repository are public,
// so every such value is masked before anything else is printed.
// Usage: node scripts/report-rayfin-result.mjs <result.json> <expected status>
// Exits 1 when the file is missing or unreadable, or its status isn't the expected one.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const IDENTIFYING_KEY = /id$|url$|key$|name$|workspace|tenant|item|host|subject|principal|user|email/iu;

/** Every string under an identifying key, at any depth. */
export function identifyingValues(value, key = '') {
  if (typeof value === 'string') return IDENTIFYING_KEY.test(key) && value.trim() ? [value] : [];
  if (Array.isArray(value)) return value.flatMap((entry) => identifyingValues(entry, key));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([child, entry]) => identifyingValues(entry, child));
  }
  return [];
}

/** The lines to print, masks first, and whether the result is the expected one. */
export function report(text, expected) {
  let result;
  try {
    result = JSON.parse(text);
  } catch {
    return { ok: false, lines: ['::error::Rayfin produced no JSON result. Its error output is in the log above.'] };
  }
  const masks = [...new Set(identifyingValues(result))].map((value) => `::add-mask::${value}`);
  const status = typeof result?.status === 'string' ? result.status : 'unknown';
  const blocked = result?.blocked === true;
  const ok = status === expected && !blocked;
  const lines = [...masks, `Rayfin result: ${status}${blocked ? ' (blocked by preflight checks)' : ''}`];
  for (const field of ['reason', 'message', 'hint']) {
    if (typeof result?.[field] === 'string' && result[field].trim()) lines.push(`${field}: ${result[field]}`);
  }
  if (blocked) lines.push('::error::Rayfin preflight checks blocked the deployment. Run `npx rayfin up -n` locally against the same workspace to see which check failed.');
  else if (!ok) lines.push(`::error::Expected Rayfin status "${expected}", got "${status}".`);
  return { ok, lines };
}

function main() {
  const [file, expected] = process.argv.slice(2);
  if (!file || !expected) {
    console.error('Usage: node scripts/report-rayfin-result.mjs <result.json> <expected status>');
    process.exit(2);
  }
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    // Reported below as "no JSON result".
  }
  const { ok, lines } = report(text, expected);
  for (const line of lines) console.log(line);
  if (!ok) process.exit(1);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main();
