#!/usr/bin/env node
// Reports a `rayfin up --json` result in a GitHub Actions log without publishing
// the deployment's identifiers. The JSON names the workspace, item, API URL,
// publishable key and hosting URL, and logs of a public repository are public,
// so every such value is masked before anything else is printed.
// Usage: node scripts/report-rayfin-result.mjs <result.json> <expected status>
// Exits 1 when the file is missing or unreadable, or its status isn't the expected one.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// Not every key ending in `name`: step and check names must stay readable.
const IDENTIFYING_KEY = /id$|url$|key$|workspace|tenant|item|capacity|host|subject|principal|user|email|displayname/iu;

// Status words that can sit under an identifying key (for example a per-item
// status). Masking one would hide it everywhere in the log, including the
// "Rayfin result" line.
const PLAIN_VALUES = new Set(['success', 'error', 'failed', 'skipped', 'cancelled', 'dry-run', 'created', 'updated', 'unchanged', 'pending', 'none', 'true', 'false', 'user']);

/** Every string under an identifying key, at any depth, except plain status words. */
export function identifyingValues(value, key = '') {
  if (typeof value === 'string') {
    return IDENTIFYING_KEY.test(key) && value.trim() && !PLAIN_VALUES.has(value.trim().toLowerCase()) ? [value] : [];
  }
  if (Array.isArray(value)) return value.flatMap((entry) => identifyingValues(entry, key));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([child, entry]) => identifyingValues(entry, child));
  }
  return [];
}

/** `label: text` lines for an error given as a string or an object with code and message. */
function describeError(label, error) {
  if (typeof error === 'string') return error.trim() ? [`${label}: ${error}`] : [];
  if (!error || typeof error !== 'object') return [];
  const parts = ['code', 'message', 'hint']
    .map((field) => error[field])
    .filter((text) => typeof text === 'string' && text.trim());
  return parts.length ? [`${label}: ${parts.join(' | ')}`] : [];
}

/** Every nested object whose status is 'error' or 'failed', as `failed <name>: <detail>`. */
function failedSteps(value, path = []) {
  if (Array.isArray(value)) return value.flatMap((entry, index) => failedSteps(entry, [...path, String(index)]));
  if (!value || typeof value !== 'object') return [];
  const lines = [];
  if (path.length && ['error', 'failed'].includes(value.status)) {
    const name = ['name', 'step', 'id', 'kind'].map((field) => value[field]).find((text) => typeof text === 'string') ?? path.join('.');
    const detail = describeError('detail', value.error ?? value.message)[0]?.slice('detail: '.length) ?? 'no detail';
    lines.push(`failed ${name}: ${detail}`);
  }
  for (const [key, entry] of Object.entries(value)) {
    if (key !== 'error') lines.push(...failedSteps(entry, [...path, key]));
  }
  return lines;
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
  // Rayfin's JSON errors are `{ status: 'error', error: <message or object> }`,
  // and a failed step inside a result carries its own `status: 'error'`.
  lines.push(...describeError('error', result?.error));
  for (const failure of failedSteps(result)) lines.push(failure);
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
