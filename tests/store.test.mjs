import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config, context, get, init, list, put, validate } from '../lib/store.mjs';

const record = (id, title, extra) => ({ id, title, type: 'rule', ...extra });
const write = (path, value) => writeFileSync(path, JSON.stringify(value));
function workspace(t) {
  const tmp = mkdtempSync(join(tmpdir(), 'holz-'));
  const previous = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = join(tmp, 'user');
  t.after(() => {
    if (previous === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = previous;
    rmSync(tmp, { recursive: true, force: true });
  });
  return join(tmp, 'project');
}

test('init seeds missing records, preserves custom files, and merges XDG settings', t => {
  const root = workspace(t);
  mkdirSync(join(root, 'data'), { recursive: true });
  const file = join(root, 'data/rules.json');
  write(file, [record('a', 'Original')]);
  assert.deepEqual(init(root, { rulesFile: file }), { sources: ['.'] });
  assert.equal(existsSync(process.env.XDG_CONFIG_HOME), false);
  put(root, record('a', 'My title'));
  mkdirSync(join(process.env.XDG_CONFIG_HOME, 'holz-ui'), { recursive: true });
  const user = join(process.env.XDG_CONFIG_HOME, 'holz-ui/config.json');
  write(user, { sources: ['shared'], version: 2 });
  const project = join(root, 'holz.config.json');
  write(project, { version: 3 });
  write(file, [record('a', 'Changed default'), record('b', 'Added')]);
  const edited = [user, project].map(p => readFileSync(p, 'utf8'));
  assert.deepEqual(init(root, { rulesFile: file }), { sources: ['shared'], version: 3 });
  assert.deepEqual([user, project].map(p => readFileSync(p, 'utf8')), edited);
  assert.deepEqual(list(root), [record('a', 'My title'), record('b', 'Added')]);
  assert.deepEqual(config(root), init(root, { config: { version: 4 } }));
});

test('validates the record shape and rejects unsafe paths before writing', t => {
  const root = workspace(t);
  for (const id of ['../a', '/abs', 'a/b', 'a\\b', '.', '', 'a.json', 'a\n', 'a'.repeat(129)])
    assert.throws(() => put(root, record(id, 'Title')), /id/);
  for (const extra of [{ type: 'unknown' }, { title: '   ' }, { links: 'a' }, { links: ['../x'] }, { links: ['x', 'x'] }])
    assert.throws(() => validate(record('abc', 'Title', extra)), TypeError);
  assert.deepEqual(list(root), []);
  const valid = record('abc-1_2', 'Title', { custom: { count: 3 }, links: ['missing'] });
  assert.deepEqual(put(root, valid), valid);
  assert.deepEqual(list(root), [valid]);
});

test('context ranks direct hits then one-hop neighbors with deterministic ties and compact output', t => {
  const root = workspace(t);
  for (const item of [
    record('z', 'Shared heading', { links: ['target', 'missing'] }),
    record('a', 'Shared heading', { links: ['target'] }),
    record('target', 'Destination', { details: { hint: 'Pigment' } }),
    record('back', 'Incoming', { links: ['z'] }),
  ]) put(root, item);
  const rows = context(root, 'shared (heading*)');
  assert.deepEqual(rows.map(r => r.id), ['a', 'z', 'back', 'target']);
  assert.deepEqual(rows[0], { id: 'a', type: 'rule', title: 'Shared heading', links: ['target'] });
  assert.deepEqual(context(root, 'shared', 1), rows.slice(0, 1));
  assert.deepEqual(context(root, 'pigment').map(r => r.id), ['target', 'a', 'z']);
  assert.deepEqual(context(root, '?!'), []);
  assert.deepEqual(context(root, 'shared', 0), []);
  assert.throws(() => context(root, 'shared', -1), RangeError);
});

test('cached lookup notices external edits, new records, removed links and deletions', t => {
  const root = workspace(t);
  put(root, record('a', 'Blue', { links: ['b'] }));
  put(root, record('b', 'Square'));
  const path = join(root, '.holz/records/a.json');
  const snapshot = readFileSync(path, 'utf8');
  const times = statSync(path);
  assert.equal(context(root, 'blue').length, 2);
  writeFileSync(path, snapshot.replace('Blue', 'Gold').replace('"b"', '"c"'));
  utimesSync(path, times.atime, times.mtime);
  put(root, record('c', 'Triangle'));
  assert.deepEqual(context(root, 'gold').map(r => r.id), ['a', 'c']);
  assert.deepEqual(context(root, 'blue'), []);
  assert.deepEqual(context(root, 'square').map(r => r.id), ['b']);
  rmSync(path);
  assert.deepEqual(context(root, 'gold'), []);
  const db = new DatabaseSync(join(root, '.holz/index.sqlite'));
  try { assert.equal(db.prepare('SELECT count(*) AS n FROM edges').get().n, 0); }
  finally { db.close(); }
});

test('malformed records fail visibly and a repaired record can be indexed', t => {
  const root = workspace(t);
  put(root, record('a', 'First'));
  const path = join(root, '.holz/records/b.json');
  write(path, record('c', 'Wrong filename'));
  assert.throws(() => context(root, 'first'), /filename/);
  write(path, record('b', 'Second'));
  assert.equal(context(root, 'second')[0].id, 'b');
  rmSync(path);
  symlinkSync('a.json', path);
  assert.throws(() => list(root), /regular record/);
});

test('default init ignores project-local rules and preserves existing preferences', t => {
  const root = workspace(t);
  mkdirSync(join(root, 'data'), { recursive: true });
  writeFileSync(join(root, 'data/rules.json'), 'invalid local JSON');
  const result = init(root, { config: { theme: 'print' } });
  assert.deepEqual(result, { sources: ['.'], theme: 'print' });
  assert.equal(existsSync(process.env.XDG_CONFIG_HOME), false);
  const packaged = new URL('../data/rules.json', import.meta.url);
  const defaults = existsSync(packaged) ? JSON.parse(readFileSync(packaged, 'utf8')) : [];
  assert.deepEqual(list(root).map(r => r.id), defaults.map(r => r.id).sort());
});

test('fresh processes retrieve actionable fields and a linked component under a full hit budget', t => {
  const root = workspace(t);
  const rule = record('rule-tone', 'Alert tone', {
    body: 'Use a neutral surface.', do: 'Pair the icon with text.', dont: 'Rely on hue alone.',
    rationale: 'Alerts must remain distinguishable.', source: 'https://example.org/alerts',
    examples: [{ path: 'fixtures/alert.html' }], links: ['banner'],
  });
  const decision = record('decision-tone', 'Alert tone', {
    type: 'decision', action: 'adopt', scopeMode: 'project', includesFuture: true,
    scope: [{ file: 'src/banner.ts', line: 11 }], exceptions: [{ file: 'src/legacy.ts' }],
    why: ['Readability'], styles: { background: 'var(--neutral)' }, links: ['banner'],
  });
  const component = record('banner', 'Banner', { type: 'component', file: 'src/banner.ts' });
  for (const item of [rule, decision, component]) put(root, item);
  for (let i = 0; i < 9; i++) put(root, record('other-' + i, 'Alert tone', { links: ['banner'] }));
  const moduleURL = new URL('../lib/store.mjs', import.meta.url).href;
  function fresh(query, limit) {
    const code = 'import {context} from ' + JSON.stringify(moduleURL)
      + '; console.log(JSON.stringify(context(process.argv[1], process.argv[2], Number(process.argv[3]))))';
    return JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code, root, query, String(limit)], { encoding: 'utf8' }));
  }
  assert.deepEqual(fresh('distinguishable', 2), [rule, component]);
  assert.deepEqual(fresh('readability', 2), [decision, component]);
  const crowded = fresh('alert', 3);
  assert.equal(crowded.length, 3);
  assert.deepEqual(crowded.at(-1), component);
  assert.deepEqual(fresh('alert', 3), crowded);
});

test('large projections stay within the serialized byte limit and expand by exact ID', t => {
  const root = workspace(t);
  const long = '🌲"\n'.repeat(2000);
  const value = record('oversize', long, {
    body: long, scope: [{ file: 'ui.ts', note: long }], why: [long], examples: [long],
    source: long, do: long, dont: long, styles: { color: long }, links: Array.from({ length: 90 }, (_, i) => 'link-' + i),
  });
  put(root, value);
  const [row] = context(root, 'oversize');
  assert.ok(Buffer.byteLength(JSON.stringify(row)) <= 4096);
  assert.equal(row.truncated, true);
  assert.ok(row.links.length > 0 && row.links.length < value.links.length);
  assert.ok(row.links.every(id => value.links.includes(id)));
  assert.equal(row.scope[0].file, 'ui.ts');
  assert.deepEqual(get(root, row.id), value);
  assert.throws(() => get(root, '../escape'), /Invalid record id/);
});

test('existing title-only index upgrades on lookup and picks up later guidance edits', t => {
  const root = workspace(t);
  put(root, record('prompt', 'Prompt', { do: 'Show a label' }));
  const db = new DatabaseSync(join(root, '.holz/index.sqlite'));
  db.exec('CREATE TABLE docs(id TEXT PRIMARY KEY, stamp TEXT, type TEXT, title TEXT)');
  db.prepare('INSERT INTO docs VALUES(?,?,?,?)').run('prompt', 'legacy', 'rule', 'Prompt');
  db.close();
  assert.equal(context(root, 'label')[0].do, 'Show a label');
  put(root, record('prompt', 'Prompt', { do: 'Show a caption' }));
  assert.deepEqual(context(root, 'label'), []);
  assert.equal(context(root, 'caption')[0].do, 'Show a caption');
});
