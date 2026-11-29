import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { get, list, put } from '../lib/store.mjs';
import { importTokens } from '../lib/tokens.mjs';

function workspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'holz-tokens-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
function save(root, data) {
  writeFileSync(join(root, 'tokens.json'), JSON.stringify(data));
}
function byPath(root) {
  return new Map(list(root).filter(r => r.type === 'token').map(r => [r.path, r]));
}

test('imports nested root tokens, aliases and property references into fresh-process context', t => {
  const root = workspace(t);
  const input = {
    semantic: { $type: 'number', inset: { $value: '{space.alias}' } },
    space: {
      $type: 'dimension',
      alias: { $value: '{space.scale/~.$root}' },
      'scale/~': {
        $root: { $value: { value: 14, unit: 'px' }, $description: 'Baseline inset' },
        double: { $value: { value: 28, unit: { $ref: '#/space/scale~1~0/$root/$value/unit' } } },
      },
    },
    offset: { $type: 'number', $ref: '#/space/scale~1~0/$root/$value/value' },
    list: { $type: 'fontFamily', $value: ['System UI', 'serif'] },
    font: { $type: 'fontFamily', $ref: '#/list/$value/0' },
  };
  save(root, input);
  const report = importTokens(root, 'tokens.json', 'day');
  assert.equal(report.created, 7);
  const rows = byPath(root);
  const base = rows.get('space.scale/~.$root');
  const alias = rows.get('space.alias');
  assert.deepEqual(base.dtcg, input.space['scale/~'].$root);
  assert.equal(alias.value, '{space.scale/~.$root}');
  assert.deepEqual(alias.resolvedValue, { value: 14, unit: 'px' });
  assert.deepEqual(alias.links, ['day', base.id]);
  assert.deepEqual(rows.get('offset').value, { $ref: input.offset.$ref });
  assert.equal(rows.get('offset').resolvedValue, 14);
  assert.equal(rows.get('font').resolvedValue, 'System UI');
  assert.equal(rows.get('semantic.inset').tokenType, 'dimension');
  assert.deepEqual(rows.get('space.scale/~.double').resolvedValue, { value: 28, unit: 'px' });
  const store = new URL('../lib/store.mjs', import.meta.url).href;
  const code = 'import {context} from ' + JSON.stringify(store)
    + '; console.log(JSON.stringify(context(process.argv[1], "Baseline", 8)))';
  const previews = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code, root]));
  assert.deepEqual(previews[0].value, { value: 14, unit: 'px' });
  assert.equal(previews[0].file, 'tokens.json');
  assert.equal(previews[0].sourceFormat, 'DTCG 2025.10');
  assert.ok(previews.some(r => r.id === alias.id));
  assert.ok(previews.some(r => r.id === 'day'));
  assert.deepEqual(JSON.parse(readFileSync(join(root, 'tokens.json'))), input);
});

test('reimport preserves IDs, skips unchanged files and refreshes dependent values', t => {
  const root = workspace(t);
  const input = { $type: 'number', foo: { $value: 1 }, Foo: { $value: 2 }, alias: { $value: '{foo}' } };
  put(root, { id: 'day', type: 'theme', title: 'Custom theme', links: ['guidance'] });
  save(root, input);
  const first = importTokens(root, 'tokens.json', 'day');
  const rows = byPath(root);
  const filename = join(root, '.holz/records', rows.get('Foo').id + '.json');
  const before = statSync(filename, { bigint: true });
  assert.equal(importTokens(root, 'tokens.json', 'day').unchanged, 3);
  save(root, { ...input, foo: { $value: 3 } });
  const next = importTokens(root, 'tokens.json', 'day');
  assert.deepEqual(next, { ...first, created: 0, updated: 2, unchanged: 1 });
  assert.equal(statSync(filename, { bigint: true }).ctimeNs, before.ctimeNs);
  assert.equal(get(root, rows.get('alias').id).resolvedValue, 3);
  assert.equal(get(root, 'day').title, 'Custom theme');
  assert.ok(importTokens(root, 'tokens.json', 'night').tokenIds.every(id => !first.tokenIds.includes(id)));
});

test('invalid documents and ownership conflicts fail before registry writes', t => {
  const root = workspace(t);
  for (const [document, error] of [
    [{ a: { $value: '{a}' } }, /Circular/],
    [{ a: { $value: '{missing}' } }, /Unknown token/],
    [{ a: { $value: 3 } }, /Missing token type/],
    [{ $extends: '{layout}' }, /extension/],
    [{ a: { $type: 'number', $value: 1, b: {} } }, /structure/],
    [{ a: { $ref: 'external.json#/v' } }, /local/],
    [{ $type: 'number', a: { $value: [1] }, b: { $ref: '#/a/$value/length' } }, /property/],
  ]) {
    save(root, document);
    assert.throws(() => importTokens(root, 'tokens.json', 'day'), error);
    assert.deepEqual(list(root), []);
  }
  save(root, { $type: 'number', a: { $value: 1 } });
  assert.throws(() => importTokens(root, 'tokens.json', '../day'), /id/);
  put(root, { id: 'day', type: 'rule', title: 'Existing rule' });
  assert.throws(() => importTokens(root, 'tokens.json', 'day'), /Theme ID in use/);
  assert.equal(list(root).length, 1);
});
