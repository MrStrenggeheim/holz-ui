import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {playwright} from '../adapters/playwright.mjs';

const cli=fileURLToPath(new URL('../bin/holz.mjs',import.meta.url));
const example=fileURLToPath(new URL('../examples/workbench/index.html',import.meta.url));

function workspace(t) {
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'holz-acceptance-'));
  t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));
  const env={...process.env,PLAYWRIGHT_BROWSERS_PATH:process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(),'.cache/ms-playwright'),HOME:path.join(temp,'home'),XDG_CONFIG_HOME:path.join(temp,'config')};
  const make=name=>{
    const dir=path.join(temp,name);
    fs.mkdirSync(dir,{recursive:true});
    fs.copyFileSync(example,path.join(dir,'index.html'));
    return dir;
  };
  function run(root,args,expected=0,input) {
    const proc=spawnSync(process.execPath,[cli,'--root',root,...args],{env,encoding:'utf8',input,timeout:20000});
    assert.equal(proc.status,expected,proc.stderr+'\n'+proc.stdout);
    return JSON.parse(proc.stdout);
  }
  return {env,make,run};
}

async function start(root,env,...args) {
  const proc=spawn(process.execPath,[cli,'--root',root,...args],{env,stdio:['ignore','pipe','pipe']});
  const close=once(proc,'exit');
  let stderr='';
  proc.stderr.on('data',d=>stderr+=d);
  const lines=createInterface({input:proc.stdout})[Symbol.asyncIterator]();
  const first=await lines.next();
  assert(!first.done,stderr);
  const url=new URL(first.value);
  return {
    async select({lifetime,choice=0,scopeMode='project',scope,action='adopt',initIfMissing=false}) {
      const state=await (await fetch(new URL('/api/state',url))).json();
      const group=state.groups.find(g=>g.role==='save') || state.groups[0];
      const variant=group.variants[choice];
      const indices=group.variants.flatMap(v=>v.usages).map(u=>u.index);
      const response=await fetch(new URL('/api/decisions',url),{method:'POST',headers:{
        origin:url.origin,'content-type':'application/json','x-review-token':state.token},
        body:JSON.stringify({revision:state.revision,groupId:group.id,variantId:variant.id,action,lifetime,
          scopeMode,scope:scope || (scopeMode==='concept'?[variant.usages[0].index]:indices),initIfMissing})});
      assert.equal(response.status,201,await response.text());
      const receipt=JSON.parse((await lines.next()).value);
      assert.equal(receipt.lifetime,lifetime);
      return receipt;
    },
    async close(){proc.kill('SIGTERM');await close;}
  };
}
test('an empty directory can retrieve guidance and inventory source without initialization',t=>{
  const {env,make,run}=workspace(t), root=make('first');
  const guidance=run(root,['guide','toolbar hierarchy']);
  assert(guidance.length && guidance.every(r=>r.origin==='default'));
  assert.equal(run(root,['audit','--source']).mode,'source');
  assert.deepEqual(fs.readdirSync(root),['index.html']);
  assert.equal(fs.existsSync(env.XDG_CONFIG_HOME),false);
});

test('initialization uses bundled rules and inventory leaves authored records alone',t=>{
  const {make,run}=workspace(t), root=make('registry');
  run(root,['init','--no-agent']);
  const records=path.join(root,'.holz','records');
  assert.deepEqual(fs.readdirSync(records),[]);
  assert.equal(run(root,['get','keyboard-task']).origin,'default');
  assert(run(root,['inventory']).components.length>0);
  assert.deepEqual(fs.readdirSync(records),[]);
  const override={id:'keyboard-task',type:'rule',title:'Keyboard task for editors'};
  fs.writeFileSync(path.join(records,'keyboard-task.json'),JSON.stringify(override));
  const expected={...override,origin:'project'};
  assert.deepEqual(run(root,['get','keyboard-task']),expected);
  assert.deepEqual(run(root,['list','rule']).filter(rule=>rule.id==='keyboard-task'),[expected]);
  assert.deepEqual(run(root,['context','keyboard task','--limit','1']).map(({id,origin})=>[id,origin]),
    [['keyboard-task','project']]);
});

test('one review verifies a throwaway choice, shares a preference and applies a scoped project override',
  {skip:!playwright(process.cwd()),timeout:45000},async t=>{
    const {env,make,run}=workspace(t), root=make('first'), next=make('second');
    const review=await start(root,env,'review');
    try {
      const onceReceipt=await review.select({lifetime:'once'});
      const verify=()=>run(root,['check','--decision','-'],0,JSON.stringify(onceReceipt));
      const broken=run(root,['check','--decision','-'],1,JSON.stringify(onceReceipt));
      assert.equal(broken.findings.filter(f=>f.severity==='error').length,2);
      const file=path.join(root,'index.html');
      const before=fs.readFileSync(file,'utf8');
      fs.writeFileSync(file,before.replace('class="ink"','class="clay"').replace('class="plain"','class="clay"'));
      assert(verify().ok);
      assert.deepEqual(fs.readdirSync(root),['index.html']);
      assert(!fs.existsSync(env.XDG_CONFIG_HOME));
      fs.writeFileSync(file,before);
      await review.select({lifetime:'user'});
      const inherited=run(next,['context','save']);
      assert(inherited.some(r=>r.origin==='user'));
      assert.equal(JSON.stringify(inherited.filter(r=>r.origin==='user')).includes(root),false);
      assert.deepEqual(fs.readdirSync(next),['index.html']);
      const local=await review.select({lifetime:'project',choice:1,scopeMode:'selected',scope:[0],initIfMissing:true});
      const withProject=run(root,['context','save']);
      assert(withProject.some(r=>r.origin==='project' && r.id===local.decision.id));
      assert(run(next,['context','save']).every(r=>r.id!==local.decision.id));
      const result=run(root,['check','--visual'],1);
      assert.equal(result.findings.filter(f=>f.id===local.decision.id).length,1);
      fs.writeFileSync(file,before.replace('class="clay"','class="ink"'));
      assert(run(root,['check','--visual']).ok);
    } finally {await review.close();}
  });

test('a scoped refactor catches a reintroduced difference after repair and leaves app edits to the owner',
  {skip:!playwright(process.cwd()), timeout:60000}, t=>{
    const {make,run}=workspace(t), root=make('relationship'), file=path.join(root,'index.html');
    const content='<header><button>Previous</button><input type="search"></header>';
    const inconsistent='<style>button {border-radius:1em} input {border-radius:0}</style>'+content;
    fs.writeFileSync(file,inconsistent);
    const initialized=run(root,['init','--no-agent']);
    const difference=initialized.queue.find(item=>item.rule==='toolbar-radius');
    assert(difference);
    assert.deepEqual(initialized.decisions,[]);
    run(root,['refactor',difference.id,'adopt']);
    assert.equal(fs.readFileSync(file,'utf8'),inconsistent);
    assert.equal(run(root,['check','--visual'],1).coverage.relationships.violated,1);
    fs.writeFileSync(file,'<style>button,input {border-radius:inherit}</style>'+content);
    assert.equal(run(root,['check','--visual']).coverage.relationships.fulfilled,1);
    fs.writeFileSync(file,inconsistent);
    assert.equal(run(root,['check','--visual'],1).coverage.relationships.violated,1);
  });

test('a one-off concept receipt catches a later visual regression without project files',
  {skip:!playwright(process.cwd()),timeout:35000},async t=>{
    const {env,make,run}=workspace(t), root=make('concept');
    const alt=path.join(root,'other.html'), original=fs.readFileSync(example,'utf8');
    fs.writeFileSync(alt,original.replaceAll('#823f31','#13415a'));
    const review=await start(root,env,'concept','--viewport','390x844','save-directions','index.html','other.html');
    try {
      const receipt=await review.select({lifetime:'once',choice:1,scopeMode:'concept'});
      assert(run(root,['check','--decision','-'],0,JSON.stringify(receipt)).ok);
      fs.writeFileSync(alt,original);
      assert.equal(run(root,['check','--decision','-'],1,JSON.stringify(receipt)).ok,false);
      assert.deepEqual(fs.readdirSync(root).sort(),['index.html','other.html']);
    } finally {await review.close();}
  });

test('labeled controls are reviewed by visible content clearance, including a nested end icon',
  {skip:!playwright(process.cwd()),timeout:60000}, t=>{
    const {make,run}=workspace(t), root=make('inset'), file=path.join(root,'index.html');
    const page=(repair)=>`<style>summary{display:inline-flex;width:max-content;padding-inline:12px ${repair?'12px':'0'};gap:4px}button{width:120px;padding:0;text-align:center}</style>
      <details><summary id="trigger"><span>Details</span><svg width="12" height="12"><circle cx="6" cy="6" r="4"/></svg></summary></details><button>Open</button>`;
    fs.writeFileSync(file,page(false));
    const review=run(root,['init','--no-agent']);
    const hits=review.queue.filter(c=>c.rule==='labeled-control-inline-clearance');
    assert.equal(hits.length,1);
    run(root,['refactor',hits[0].id,'adopt']);
    fs.writeFileSync(file,page(true));
    assert.equal(run(root,['check','--visual']).coverage.relationships.fulfilled,1);
  });
