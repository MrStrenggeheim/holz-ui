import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
