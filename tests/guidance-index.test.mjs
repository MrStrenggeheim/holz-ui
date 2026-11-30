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

test('exact aliases, source paths and selectors return the project choice and its registered scenario', async t => {
  const root = await mkdtemp(join(tmpdir(), 'holz-guidance-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  init(root);
  put(root, {id:'zoom-popup',type:'component',title:'Zoom popup',aliases:['Zoom menu'],
    file:'media/editor.html',files:['media/editor.css'],selector:'#zoomOptions'});
  put(root, {id:'dock-alignment',type:'rule',title:'Align both horizontal edges',links:['zoom-popup'],
    check:{kind:'scenario',id:'toolbar-geometry'}});
  put(root, {id:'toolbar-geometry',type:'scenario',title:'Check layout at three widths'});
  put(root, {id:'observed-button',type:'component',title:'Zoom menu',status:'observed',file:'media/editor.css'});
  for (const [target, query] of [[root, 'zoom menu'], [root, 'media/editor.html#zoomOptions'],
    [root, './media/editor.css'], [join(root, 'media'), 'editor.html #zoomOptions']]) {
    const result = guidance(target, root, query, 3);
    assert.deepEqual(result.map(r => r.id), ['zoom-popup','dock-alignment','toolbar-geometry']);
    assert.deepEqual(result[1].check, {kind:'scenario',id:'toolbar-geometry'});
  }
});

test('indexed guidance tolerates a query and record using different plural forms', async t => {
  const root = await mkdtemp(join(tmpdir(), 'holz-guidance-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  init(root);
  put(root, {id:'field-guide',type:'reference',title:'A quokka'});
  assert.deepEqual(guidance(root, root, 'quokkas').map(r => r.id), ['field-guide']);
});

test('bundled method IDs expand to their full markdown', () => {
  const method = bundledGuidance().find(r => r.type === 'method');
  assert(method);
  assert(method.content.startsWith('# '));
  assert(method.content.includes(method.title));
  assert(method.module.endsWith('.md'));
});
