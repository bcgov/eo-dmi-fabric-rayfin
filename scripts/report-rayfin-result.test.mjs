import { test } from 'node:test';
import assert from 'node:assert/strict';
import { report } from './report-rayfin-result.mjs';

const success = {
  status: 'success',
  deployment: {
    rayfinItemId: 'item-guid',
    itemName: 'permit-rayfin-app',
    rayfinApiUrl: 'https://region.example/backend',
    fabricWorkspaceId: 'workspace-guid',
    fabricPortalUrl: 'https://portal.example/',
    publishableKey: 'pk-example',
    hostingUrl: 'https://app.example/',
  },
  persistence: { workspaceKey: 'workspace-key', configUpdated: true, envBackup: null },
};

test('masks every deployment identifier before printing the status', () => {
  const { ok, lines } = report(JSON.stringify(success), 'success');
  assert.equal(ok, true);
  const status = lines.indexOf('Rayfin result: success');
  for (const value of ['item-guid', 'permit-rayfin-app', 'https://region.example/backend', 'workspace-guid', 'https://portal.example/', 'pk-example', 'https://app.example/', 'workspace-key']) {
    const mask = lines.indexOf(`::add-mask::${value}`);
    assert.ok(mask >= 0 && mask < status, `${value} is masked before the status line`);
  }
  assert.ok(lines.every((line) => line.startsWith('::add-mask::') || !/guid|pk-example|example\//u.test(line)));
});

test('never masks a status word, so the result line stays readable', () => {
  const result = { status: 'success', deployment: { itemName: 'app' }, components: { hosting: { status: 'success' }, userStatus: 'success' } };
  const { ok, lines } = report(JSON.stringify(result), 'success');
  assert.equal(ok, true);
  assert.ok(!lines.includes('::add-mask::success'));
  assert.ok(lines.includes('::add-mask::app'));
});

test('fails with the reason when the status is not the expected one', () => {
  const cancelled = { status: 'cancelled', reason: 'identity-takeover', message: 'The app runs as another identity.', hint: 'Pass --allow-takeover.' };
  const { ok, lines } = report(JSON.stringify(cancelled), 'success');
  assert.equal(ok, false);
  assert.ok(lines.includes('reason: identity-takeover'));
  assert.ok(lines.includes('hint: Pass --allow-takeover.'));
  assert.ok(lines.at(-1).startsWith('::error::Expected Rayfin status "success", got "cancelled"'));
});

test('prints the error and every failed step of an error result', () => {
  const failed = {
    status: 'error',
    error: 'Static hosting deployment failed.',
    steps: [
      { name: 'functionsBuild', status: 'success' },
      { name: 'staticUpload', status: 'error', error: { code: 'Forbidden', message: 'The caller lacks permission.' } },
    ],
  };
  const { ok, lines } = report(JSON.stringify(failed), 'success');
  assert.equal(ok, false);
  assert.ok(lines.includes('error: Static hosting deployment failed.'));
  assert.ok(lines.includes('failed staticUpload: Forbidden | The caller lacks permission.'));
  assert.ok(!lines.some((line) => line.includes('failed functionsBuild')));
  assert.ok(!lines.includes('::add-mask::staticUpload'), 'step names are not masked');
});

test('accepts an unblocked dry run for a preview, and fails a blocked one', () => {
  assert.equal(report(JSON.stringify({ status: 'dry-run', blocked: false, plan: { workspaceId: 'w', workspaceName: 'Name' } }), 'dry-run').ok, true);
  const blocked = report(JSON.stringify({ status: 'dry-run', blocked: true, plan: { workspaceId: 'w' } }), 'dry-run');
  assert.equal(blocked.ok, false);
  assert.match(blocked.lines.at(-1), /preflight checks blocked/u);
});

test('fails when there is no JSON result', () => {
  for (const text of ['', 'not json']) {
    const { ok, lines } = report(text, 'success');
    assert.equal(ok, false);
    assert.match(lines[0], /^::error::Rayfin produced no JSON result/u);
  }
});
