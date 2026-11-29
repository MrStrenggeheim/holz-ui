import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import test from 'node:test';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {audit} from '../lib/audit.mjs';
import {check} from '../lib/check.mjs';
import {serve} from '../lib/review.mjs';
import {list,context} from '../lib/store.mjs';
import {snapshot,approve} from '../lib/snapshot.mjs';
import {playwright} from '../adapters/playwright.mjs';

const cli=fileURLToPath(new URL('../bin/holz.mjs',import.meta.url));
test('installed workflow records a visual choice, detects drift and clears it after consolidation',{skip:!playwright(process.cwd())},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'holz-loop-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  execFileSync(process.execPath,[cli,'demo',root]);
  const first=await audit(root,{mode:'computed',screenshots:true});
  const group=first.groups.find(g=>g.role==='save');
  assert.equal(group.variants.length,3);
  const {server,url}=await serve(root,first);
  t.after(()=>server.close());
  const state=await (await fetch(url+'/api/state')).json();
  const res=await fetch(url+'/api/decisions',{method:'POST',headers:{'Content-Type':'application/json','X-Review-Token':state.token,Origin:url},
    body:JSON.stringify({revision:state.revision,groupId:group.id,variantId:group.variants[0].id,scope:[0,1,2],scopeMode:'project',action:'adopt',why:[]})});
  assert.equal(res.status,201,await res.text());
  const read=()=>audit(root,{mode:'computed',includeUniform:true});
  assert.equal((await check(root,{auditResult:await read()})).findings.length,2);
  assert(context(root,'save').some(hit=>hit.type==='decision'));
  const file=path.join(root,'index.html');
  fs.writeFileSync(file,fs.readFileSync(file,'utf8').replaceAll('class="ink"','class="clay"').replaceAll('class="plain"','class="clay"'));
  assert.equal((await check(root,{auditResult:await read()})).ok,true);
  const shot=await snapshot(root,'workbench-reference');
  approve(root,shot.id,shot.hash);
  assert.equal((await snapshot(root,shot.id)).match,true);
  assert(fs.existsSync(path.join(root,list(root).find(r=>r.id===shot.id).image)));
});

test('accessibility pass returns the offending control and succeeds after repair',{skip:!playwright(process.cwd())},async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'holz-a11y-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const {accessibility}=await import('../lib/snapshot.mjs');
  const file=path.join(root,'test.html');
  const doc='<!doctype html><html lang="en"><title>Edit project</title><main><h1>Edit</h1><button></button></main>';
  fs.writeFileSync(file,doc);
  const cfg={sources:['test.html']};
  const broken=await accessibility(root,cfg);
  assert(broken.findings.some(f=>f.id==='button-name' && f.targets.length));
  fs.writeFileSync(file,doc.replace('<button></button>','<button>Save</button>'));
  assert.deepEqual((await accessibility(root,cfg)).findings,[]);
});
