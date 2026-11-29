import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {list,config} from './store.mjs';
import {changedFiles,sourceFiles,inside} from './files.mjs';

export async function check(root, opts={}) {
  const records = await list(root);
  const cfg = await config(root);
  const findings = [];
  const warn = (id,message,file,severity='error') => findings.push({id,severity,message,file});
  const ids = new Set(records.map(r=>r.id));
  const changed = opts.changed ? changedFiles(root) : null;
  for (const r of records) {
    for (const id of r.links || []) if (!ids.has(id)) warn(r.id,'Missing linked record '+id);
    if(r.type==='component' && r.file && !fs.existsSync(inside(root,r.file))) warn(r.id,'Component implementation is missing',r.file);
  }
  const lints = records.filter(r=>r.type==='rule' && r.check?.kind==='forbid-literal');
  if(lints.length) for(const file of sourceFiles(root,cfg.sources || ['.'])) {
    if(changed && !changed.has(file)) continue;
    const applicable=lints.filter(r=>r.check.extensions?.some(ext=>file.endsWith(ext)) && !r.check.exceptFiles?.includes(file));
    if(!applicable.length) continue;
    const lines=fs.readFileSync(inside(root,file),'utf8').split('\n');
    for(const r of applicable) if(r.check.literal) lines.forEach((line,i)=>{
      if(line.includes(r.check.literal)) warn(r.id,r.do || r.title,file+':'+(i+1),r.severity==='warning'?'warning':'error');
    });
  }
  if(opts.auditResult) {
    const history=[...(opts.decisions || []), ...records.filter(r=>r.type==='decision' && r.action!=='defer')
      .sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)) || b.id.localeCompare(a.id))];
    const sameUsage=(a,b,unique)=>a.file===b.file && (
      a.key && b.key ? a.key===b.key :
      a.selector && b.selector ? a.selector===b.selector : a.label===b.label && (unique || a.line!=null && a.line===b.line)
    );
    const verified=new Set();
    for(const group of opts.auditResult.groups) {
      const decisions=history.filter(r=>r.groupId===group.id);
      const counts=new Map();
      const labelKey=u=>JSON.stringify([u.file,u.label]);
      for(const variant of group.variants) for(const u of variant.usages) counts.set(labelKey(u),(counts.get(labelKey(u)) || 0)+1);
      for(const variant of group.variants) for(const usage of variant.usages) {
        const matches=u=>sameUsage(u,usage,counts.get(labelKey(usage))===1);
        const applicable=decisions.find(d=>d.includesFuture || (d.usages || (Array.isArray(d.scope)?d.scope:[])).some(matches));
        if(!applicable || applicable.action==='exception' || applicable.exceptions?.some(matches)) continue;
        verified.add(applicable.id);
        if(variant.id!==applicable.variantId) warn(applicable.id,'Rendered treatment differs from '+applicable.title,usage.file+(usage.line?':'+usage.line:''));
      }
    }
    for(const d of opts.decisions || []) {
      if(d.scopeMode!=='concept' && !verified.has(d.id)) warn(d.id,'No matching usages found for this decision');
    }
  }
  const runs=[];
  if(opts.run) for(const s of records.filter(r=>r.type==='scenario' && Array.isArray(r.command) && r.command.length)) {
    if(changed && s.files?.length && !s.files.some(f=>changed.has(f))) continue;
    const [cmd,...args]=s.command;
    const proc=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:120000,maxBuffer:2e6});
    runs.push({id:s.id,status:proc.status,output:(proc.stdout||'')+(proc.stderr||'')});
    if(proc.error || proc.status!==0) warn(s.id,proc.error?.message || 'Scenario failed with exit '+proc.status);
  }
  return {findings,runs,ok:!findings.some(f=>f.severity==='error')};
}
