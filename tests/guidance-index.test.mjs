import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {bundledGuidance, guidance} from '../lib/guidance.mjs';
import {init, put} from '../lib/store.mjs';

test('indexed guidance includes an incoming neighbor without matching query text', async t => {
  const root = await mkdtemp(join(tmpdir(), 'holz-guidance-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  init(root);
  put(root, {id:'beacon',type:'component',title:'Fresnel Fresnel Fresnel'});
  put(root, {id:'manual',type:'reference',title:'Assembly diagram',links:['beacon']});
  put(root, {id:'spare',type:'component',title:'Secondary unit',description:'Fresnel'});
  const result = guidance(root, root, 'Fresnel', 2);
  assert.deepEqual(result.map(r => r.id), ['beacon','manual']);
  assert(result.every(r => r.origin === 'project'));
});

test('bundled method IDs expand to their full markdown', () => {
  const method = bundledGuidance().find(r => r.type === 'method');
  assert(method);
  assert(method.content.startsWith('# '));
  assert(method.content.includes(method.title));
  assert(method.module.endsWith('.md'));
});
