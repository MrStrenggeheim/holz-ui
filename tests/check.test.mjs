import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {init,put} from '../lib/store.mjs';
import {check} from '../lib/check.mjs';
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'holz-check-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  init(root);return root;
}
test('project literal guard gives a repair and native scenario executes on request',async t=>{
  const root=fixture(t);
  put(root,{type:'rule',id:'accent',title:'Use accent token',do:'Use var(--accent)',check:{kind:'forbid-literal',extensions:['.css'],literal:'#abcdef'}});
  put(root,{type:'scenario',id:'regression',title:'Broken journey',command:[process.execPath,'-e','process.exit(2)']});
  fs.writeFileSync(path.join(root,'app.css'),'a {color:#abcdef}');
  const result=await check(root,{run:true});
  assert.equal(result.ok,false);assert(result.findings.some(f=>f.id==='accent' && f.file==='app.css:1'));
  assert(result.findings.some(f=>f.id==='regression'));
  fs.writeFileSync(path.join(root,'app.css'),'a {color:var(--accent)}');
  assert.equal((await check(root)).ok,true);
});
test('visual drift respects a scoped adoption and later explicit exception',async t=>{
  const root=fixture(t);
  const a={file:'a.html',label:'Create',line:10},b={file:'b.html',label:'Create'};
  put(root,{type:'decision',id:'one',title:'Create',action:'adopt',variantId:'good',groupId:'button',scope:[a],createdAt:'2026-01-01'});
  const opts={auditResult:{groups:[{id:'button',variants:[{id:'bad',usages:[a,b]}]}]}};
  assert.equal((await check(root,opts)).findings.length,1);
  put(root,{type:'decision',id:'two',title:'Exception',action:'exception',variantId:'bad',groupId:'button',scope:[a],createdAt:'2026-02-01'});
  assert((await check(root,opts)).ok);
});

test('a bundled rule can be linked without seeding a copy', async t=>{
  const root=fixture(t);
  put(root,{type:'pattern',id:'tab-order',title:'Navigate the tabs',links:['keyboard-task']});
  assert.deepEqual(fs.readdirSync(path.join(root,'.holz','records')),['tab-order.json']);
  assert((await check(root,{changed:true})).ok);
});

test('the quick check validates scenario wiring and a changed rule runs its scenario once', async t=>{
  const root=fixture(t);
  const git=(...args)=>execFileSync('git',args,{cwd:root,stdio:'ignore'});
  git('init','-q');
  const rule={type:'rule',id:'aligned',title:'Align the popup',check:{kind:'scenario',id:'align-popup'}};
  put(root,rule);
  const broken=await check(root,{changed:true});
  assert.equal(broken.ok,false);
  assert.equal(broken.findings[0].id,'aligned');
  assert.deepEqual(broken.runs,[]);

  put(root,{type:'scenario',id:'align-popup',title:'Check popup edges',files:['editor.css'],
    command:[process.execPath,'-e','console.log("aligned")']});
  put(root,{type:'scenario',id:'other-task',title:'Unchanged scenario',files:['elsewhere.css'],
    command:[process.execPath,'-e','process.exit(1)']});
  git('add','.');
  git('-c','user.name=Holz test','-c','user.email=holz@example.invalid','commit','-qm','fixture');
  put(root,{...rule,body:'Compare both edges'});
  put(root,{...rule,id:'another-alignment-rule',body:'Use the same test'});
  const quick=await check(root,{changed:true});
  assert(quick.ok);
  assert.deepEqual(quick.coverage.scenarios,{registered:2,run:0,passed:0});
  const affected=await check(root,{changed:true,run:true});
  assert(affected.ok);
  assert.deepEqual(affected.runs.map(run=>run.id),['align-popup']);
  assert.deepEqual(affected.coverage.scenarios,{registered:2,run:1,passed:1});
});

test('a saved adoption whose usages disappeared reports unverified visual coverage', async t=>{
  const root=fixture(t);
  put(root,{type:'decision',id:'saved',title:'Saved style',action:'adopt',groupId:'button',includesFuture:true});
  const result=await check(root,{auditResult:{groups:[]}});
  assert(result.ok);
  assert.equal(result.coverage.visual.projectDecisionsChecked,0);
  assert.equal(result.coverage.visual.unverifiedProjectDecisions,1);
  assert.deepEqual(result.findings.map(({id,severity})=>[id,severity]),[['saved','warning']]);
});
