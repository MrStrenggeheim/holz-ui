import fs from 'node:fs';
import {spawnSync} from 'node:child_process';
import {config} from './store.mjs';
import {effectiveRegistry} from './registry.mjs';
import {changedFiles,sourceFiles,inside} from './files.mjs';

const recordFile = id => '.holz/records/' + id + '.json';
const hasCommand = record => Array.isArray(record.command) && record.command.length &&
  typeof record.command[0] === 'string' && record.command[0].trim() &&
  record.command.every(arg => typeof arg === 'string');

export async function check(root, opts={}) {
  const registry = effectiveRegistry(root);
  const records = registry.map(entry=>entry.record);
  const project = registry.filter(entry=>entry.origin==='project').map(entry=>entry.record);
  const cfg = config(root);
  const findings = [];
  const warn = (id,message,file,severity='error') => findings.push({id,severity,message,file});
  const byId = new Map(records.map(r=>[r.id,r]));
  const scenarios = new Map(project.filter(r=>r.type==='scenario' && hasCommand(r)).map(r=>[r.id,r]));
  const changed = opts.changed ? changedFiles(root) : null;
  const affectedScenarios = new Set();
  for (const r of project) {
    for (const id of r.links || []) if (!byId.has(id)) warn(r.id,'Missing linked record '+id);
    if(r.type==='component' && r.file && !fs.existsSync(inside(root,r.file))) warn(r.id,'Component implementation is missing',r.file);
    if(r.type!=='rule' || r.check?.kind!=='scenario') continue;
    if (!scenarios.has(r.check.id)) {
      warn(r.id, 'Executable rule must name a project scenario with a command', recordFile(r.id));
      continue;
    }
    if (changed) {
      const dependencies = [recordFile(r.id), ...(Array.isArray(r.files) ? r.files : [])];
      for (const id of r.links ?? []) {
        const component = byId.get(id);
        if (component?.type!=='component') continue;
        dependencies.push(recordFile(id), component.file, ...(Array.isArray(component.files) ? component.files : []));
      }
      if (dependencies.some(file=>changed.has(file))) affectedScenarios.add(r.check.id);
    }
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
  const visual = {treatmentsRequested:!!opts.auditResult,projectDecisionsChecked:0,unverifiedProjectDecisions:0,
    receiptDecisionsChecked:0,approvedBaselines:project.filter(r=>r.type==='reference' && r.fixture && r.hash).length,
    baselinesCompared:0};
  if(opts.auditResult) {
    const receipts = (opts.decisions || []).filter(r=>r.scopeMode!=='concept');
    const decisions = project.filter(r=>r.type==='decision' && r.action!=='defer' && r.scopeMode!=='concept');
    const history=[...receipts, ...decisions
      .sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)) || b.id.localeCompare(a.id))];
    const sameUsage=(a,b,unique)=>a.file===b.file && (
      a.key && b.key ? a.key===b.key :
      a.selector && b.selector ? a.selector===b.selector : a.label===b.label && (unique || a.line!=null && a.line===b.line)
    );
    const matched=new Set();
    const verified=new Set();
    for(const group of opts.auditResult.groups) {
      const decisions=history.filter(r=>r.groupId===group.id);
      const counts=new Map();
      const labelKey=u=>JSON.stringify([u.file,u.label]);
      for(const variant of group.variants) for(const u of variant.usages) counts.set(labelKey(u),(counts.get(labelKey(u)) || 0)+1);
      for(const variant of group.variants) for(const usage of variant.usages) {
        const matches=u=>sameUsage(u,usage,counts.get(labelKey(usage))===1);
        const scoped=decisions.filter(d=>d.includesFuture || (d.usages || (Array.isArray(d.scope)?d.scope:[])).some(matches));
        for(const d of scoped) if(!d.exceptions?.some(matches)) matched.add(d.id);
        const [applicable]=scoped;
        if(!applicable || applicable.action==='exception' || applicable.exceptions?.some(matches)) continue;
        verified.add(applicable.id);
        if(variant.id!==applicable.variantId) warn(applicable.id,'Rendered treatment differs from '+applicable.title,usage.file+(usage.line?':'+usage.line:''));
      }
    }
    for(const d of receipts) {
      if(!verified.has(d.id)) warn(d.id,'No matching usages found for this decision');
      else visual.receiptDecisionsChecked++;
    }
    for(const d of decisions.filter(d=>d.action==='adopt')) {
      if(verified.has(d.id)) visual.projectDecisionsChecked++;
      else if(!matched.has(d.id)) {
        visual.unverifiedProjectDecisions++;
        warn(d.id,'Saved decision has no matching rendered usages',undefined,'warning');
      }
    }
  }
  const runs=[];
  let passed=0;
  if(opts.run) for(const s of scenarios.values()) {
    if(changed && Array.isArray(s.files) && s.files.length && !changed.has(recordFile(s.id)) &&
        !affectedScenarios.has(s.id) && !s.files.some(f=>changed.has(f))) continue;
    const [cmd,...args]=s.command;
    const proc=spawnSync(cmd,args,{cwd:root,encoding:'utf8',timeout:120000,maxBuffer:2e6});
    runs.push({id:s.id,status:proc.status,output:(proc.stdout||'')+(proc.stderr||'')});
    if(proc.error || proc.status!==0) warn(s.id,proc.error?.message || 'Scenario failed with exit '+proc.status);
    else passed++;
  }
  const coverage={scenarios:{registered:scenarios.size,run:runs.length,passed},visual};
  return {findings,runs,coverage,ok:!findings.some(f=>f.severity==='error')};
}
