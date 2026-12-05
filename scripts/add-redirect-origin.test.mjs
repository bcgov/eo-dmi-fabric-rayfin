import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { addRedirectOrigin } from './add-redirect-origin.mjs';

const origin = 'https://app.example';

test('adds the origin after the last list item and keeps comments', () => {
  const yml = readFileSync(new URL('../rayfin/rayfin.yml', import.meta.url), 'utf8').replace(/\r\n/gu, '\n');
  const { text, changed } = addRedirectOrigin(yml, origin);
  assert.equal(changed, true);
  const lines = text.split('\n');
  const added = lines.indexOf(`      - ${origin}`);
  assert.ok(added > 0, 'origin added with the list indentation');
  assert.ok(lines.slice(0, added).some((line) => line.includes('http://127.0.0.1:5174')), 'after the existing items');
  assert.equal(lines[added + 1]?.trim(), '# `rayfin up` registers the hosted app\'s origin automatically during', 'before the trailing comment');
  assert.equal(text.split('\n').length, yml.split('\n').length + 1);
});

test('does nothing when the origin is already there, with or without a trailing slash', () => {
  const yml = 'services:\n  auth:\n    allowedRedirectUris:\n      - "https://app.example/"\n  data:\n    enabled: true\n';
  assert.deepEqual(addRedirectOrigin(yml, origin), { text: yml, changed: false });
});

test('adds to an empty list and refuses a file without one', () => {
  const yml = 'services:\n  auth:\n    allowedRedirectUris:\n  data:\n    enabled: true\n';
  assert.match(addRedirectOrigin(yml, origin).text, /allowedRedirectUris:\n {6}- https:\/\/app\.example\n {2}data:/u);
  assert.throws(() => addRedirectOrigin('services:\n  auth: {}\n', origin), /no allowedRedirectUris/u);
});
