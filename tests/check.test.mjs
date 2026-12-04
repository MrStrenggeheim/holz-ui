import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {init,list,put} from '../lib/store.mjs';
import {check} from '../lib/check.mjs';
import {decide,reviewQueue} from '../lib/relationship-decisions.mjs';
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

const relationship = {rule:'align-edges', selectors:['#dock','#popup'], measurements:{left:[10,16]}};
function relationshipAudit(sample = {}) {
  return {groups:[], relationships:[{route:'/edit', state:'open', viewport:{width:800,height:600},
    theme:'light', findings:[relationship], observations:[relationship], gaps:[], ...sample}]};
}

test('relationship review is read-only and records one explicit choice at a time', async t=>{
  const root = fixture(t);
  const other = {...relationship, selectors:['#dock','#toolbar']};
  const audit = relationshipAudit({findings:[relationship, other]});
  const queue = reviewQueue(root, audit).queue;
  assert.deepEqual(reviewQueue(undefined, audit).queue, queue);
  const {id} = queue.find(item => item.scope.selectors.includes('#popup'));
  for (const invalid of ['*', '../rule', [id], {id}])
    assert.throws(() => decide(root, audit, invalid, 'adopt'));
  assert.throws(() => decide(root, audit, id, 'approve'));
  assert.throws(() => decide(root, relationshipAudit({findings:[]}), id, 'exception'));
  assert.deepEqual(list(root), []);
  for (const action of ['adopt','exception','defer']) {
    const saved = decide(root, audit, id, action);
    assert.deepEqual(list(root), [saved]);
    const report = reviewQueue(root, audit);
    assert.equal(report.decisions[0].action, action);
    assert.equal(report.decisions[0].status, action === 'adopt' ? 'violated' : action);
    assert.equal(report.queue.find(item => item.id !== id).action, undefined);
    assert.equal(report.coverage.fulfilled, 0);
    assert.deepEqual((await check(root,{auditResult:audit})).findings, []);
  }
});

test('adoption follows exact scope through remeasurement, missing evidence and recurrence', t=>{
  const root = fixture(t);
  const audit = relationshipAudit();
  const [{id}] = reviewQueue(root, audit).queue;
  decide(root, audit, id, 'adopt');
  const observation = {...relationship, selectors:[...relationship.selectors].reverse(), measurements:{left:[16,16]}};
  const status = sample => reviewQueue(root, relationshipAudit({findings:[], observations:[observation], ...sample})).decisions[0].status;
  assert.equal(status({viewport:{height:600,width:800}}), 'fulfilled');
  for (const change of [{route:'/view'}, {state:'closed'}, {theme:'dark'}, {viewport:{width:801,height:600}},
    {observations:[{...observation, rule:'align-bottom'}]}, {observations:[{...observation, selectors:['#other','#dock']}]},
    {observations:[]}, {observations:[{...observation, measurements:{}}]}, {gaps:[{rule:relationship.rule}]}])
    assert.equal(status(change), 'unverified');
  assert.equal(reviewQueue(root, {relationships:[]}).coverage.unverified, 1);
  const recurring = relationshipAudit({findings:[{...observation, measurements:{left:[14,21]}}]});
  const result = reviewQueue(root, recurring);
  assert.equal(result.queue[0].id, id);
  assert.equal(result.coverage.violated, 1);
  const [before] = list(root);
  assert.deepEqual(decide(root, recurring, id, 'adopt'), before);
  assert.deepEqual(result.decisions[0].recordedMeasurements, relationship.measurements);
  assert.deepEqual(result.decisions[0].currentMeasurements, {left:[14,21]});
  assert.equal(status({observations:[{...observation, passes:false}]}), 'violated');
  assert.equal(reviewQueue(root, {relationships:[]}).decisions[0].currentMeasurements, null);
});

test('review prioritizes actionable hover failures and preserves parent and child roles', t=>{
  const root = fixture(t);
  const hover = {...relationship, rule:'nested-interactive-hover'};
  const audit = relationshipAudit({findings:[relationship, hover]});
  const [first, second] = reviewQueue(root, audit).queue;
  assert.equal(first.scope.rule, hover.rule);
  decide(root, audit, first.id, 'adopt');
  const reversed = {...hover, selectors:[...hover.selectors].reverse()};
  assert.equal(reviewQueue(root, relationshipAudit({findings:[], observations:[reversed]})).coverage.unverified, 1);
  decide(root, audit, first.id, 'exception');
  assert.equal(reviewQueue(root, audit).queue[0].id, second.id);
});
