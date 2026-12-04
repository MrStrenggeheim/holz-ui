#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {findProject,temporaryStorage} from '../lib/workspace.mjs';

const help = `holz-ui · Design guidance anywhere, project memory on demand

  holz guide "simplify this toolbar"       Find design methods and scoped guidance
  holz context "edit a saved component"    Retrieve relevant rules, decisions and components
  holz audit [--source | --render]          Group inconsistent UI treatments
  holz review [--route URL]                 Compare usages and choose how long to keep a decision
  holz concept ID A.html B.html [C.html]    Compare candidate directions on the same content
  holz check --decision -                  Verify a review receipt read from stdin
  holz check --visual --a11y --run          Check applicable treatments, accessibility and scenarios
  holz install | doctor | mcp               Install for this user, inspect discovery, or serve MCP
  holz init [--route LANDING --route PAGE]   Initialize and measure a running UI
  holz refactor [--capture ID]              Inspect the queue or capture one example
  holz refactor ID adopt|exception|defer    Record the owner's choice for one scope
  holz list [TYPE] | get ID                 Browse visible records
  holz prefer ID                           Remember an existing adopted decision for this user

Project records: put FILE, inventory, tokens FILE THEME_ID, gallery, snapshot ID,
compare, approve ID HASH. Run holz demo DIR for a sample project.
Use --root DIR to work from another location. For guidance, --text gives a readable
summary and --limit N bounds the number of results. JSON is the default.
For painted bottom seams, configure audit.routes[].paintedEdges in holz.config.json
and run holz init --evidence or holz refactor --evidence.`;

const {positionals,values} = parseArgs({allowPositionals:true,options:{
  root:{type:'string'},agent:{type:'boolean'},'no-agent':{type:'boolean'},spec:{type:'string'},user:{type:'boolean'},
  limit:{type:'string'},port:{type:'string'},all:{type:'boolean'},changed:{type:'boolean'},
  json:{type:'boolean'},text:{type:'boolean'},run:{type:'boolean'},visual:{type:'boolean'},help:{type:'boolean'},
  preferences:{type:'boolean'},render:{type:'boolean'},a11y:{type:'boolean'},capture:{type:'string'},reason:{type:'string'},viewport:{type:'string'},evidence:{type:'boolean'},
  'claude-plugin':{type:'boolean'},route:{type:'string',multiple:true},source:{type:'boolean'},decision:{type:'string'}
}});
const [cmd,...args] = positionals;
const base = path.resolve(values.root || process.cwd());
const output = value => console.log(JSON.stringify(value,null,2));
const readJSON = file => JSON.parse(fs.readFileSync(file,'utf8'));

function conceptViewport(value) {
  if (!value) return undefined;
  const match = /^(\d{1,4})x(\d{1,4})$/.exec(value);
  if (!match || !Number(match[1]) || !Number(match[2])) throw Error('Use a viewport such as 390x844.');
  return {width:Number(match[1]),height:Number(match[2])};
}

async function initialize(root) {
  const {init,list,put} = await import('../lib/store.mjs');
  fs.mkdirSync(root,{recursive:true});
  const routes = cmd === 'init' ? values.route : undefined;
  init(root, routes ? {config:{audit:{routes}}} : {});
  const ignored=path.join(root,'.holz/.gitignore');
  if(!fs.existsSync(ignored)) fs.writeFileSync(ignored,'cache/\nindex.sqlite*\n');
  if(!values['no-agent'] && cmd==='init') (await import('../lib/install.mjs')).installAgent(root);
  if(values.spec) {
    const body=fs.readFileSync(path.resolve(values.spec),'utf8');
    const prior=list(root).find(r=>r.id==='product-concept');
    if(!prior || prior.body!==body) {
      const id=prior?'brief-'+createHash('sha256').update(body).digest('hex').slice(0,16):'product-concept';
      if(!list(root).some(r=>r.id===id)) put(root,{id,type:'concept',title:'Product design brief',status:'draft',body,links:prior?[prior.id]:[]});
    }
  }
}

async function run() {
  if(values.help || !cmd || cmd==='help'){console.log(help);return;}
  if(cmd==='mcp') return (await import('../lib/mcp.mjs')).serveMcp(base);
  if(cmd==='install' || cmd==='doctor' || (cmd==='init' && values.user)) {
    const {installUser,doctor}=await import('../lib/install.mjs');
    output(await (cmd==='doctor'?doctor():installUser({claudePlugin:values['claude-plugin']})));return;
  }
  if(cmd==='init'){
    await initialize(base);
    const {inspectProject,projectReport,formatReview} = await import('../lib/onboarding.mjs');
    const report=projectReport(base,await inspectProject(base,values.route),values.evidence);
    if(values.text) console.log(formatReview(report)); else output({root:base,...report});
    return;
  }
  if(cmd==='demo'){
    if(!args[0]) throw Error('Supply a new demo directory');
    const target=path.resolve(base,args[0]);
    if(fs.existsSync(target)&&fs.readdirSync(target).length) throw Error('Demo requires an empty destination');
    fs.cpSync(fileURLToPath(new URL('../examples/workbench',import.meta.url)),target,{recursive:true});
    await initialize(target);
    const {put}=await import('../lib/store.mjs');
    put(target,{id:'saving',type:'concept',title:'Save work across editors',body:'A consistent save treatment should be recognizable in every editor.'});
    put(target,{id:'save-button',type:'component',title:'Save control',file:'index.html',role:'save',links:['saving']});
    put(target,{id:'workbench-reference',type:'reference',title:'Workbench at rest',fixture:'index.html',links:['save-button']});
    console.log(target);return;
  }

  const project=findProject(base);
  const root=project || base;
  if(cmd==='guide' || cmd==='context'){
    if(!args.join(' ').trim()) throw Error('Describe the task or component');
    const {guidance}=await import('../lib/guidance.mjs');
    const hits=await guidance(base,project,args.join(' '),Number(values.limit??8));
    const {explainMethods,formatGuidance}=await import('../lib/methods.mjs');
    const result=cmd==='guide'?explainMethods(hits,Number(values.limit??8)):hits;
    if(values.text) console.log(formatGuidance(result)); else output(result);
    return;
  }

  const {config,get,list,put}=await import('../lib/store.mjs');
  const {preferences,rememberPreference,bundledGuidance}=await import('../lib/guidance.mjs');
  let storage;
  const evidenceRoot=()=>storage??=project || temporaryStorage();
  async function runAudit(extra={}) {
    const {audit}=await import('../lib/audit.mjs');
    return audit(root,{all:values.all,storageRoot:evidenceRoot(),...(values.route?{routes:values.route,sources:[]}:{}),
      ...(values.source?{sourceOnly:true}:{}),...(values.render?{mode:'computed',screenshots:true}:{}),...extra});
  }
  if(cmd==='list' || cmd==='get'){
    const {effectiveRegistry}=await import('../lib/registry.mjs');
    const visible=new Map(bundledGuidance().filter(record=>record.type==='method')
      .map(record=>[record.id,{record,origin:'default'}]));
    const entries=effectiveRegistry(project);
    for(const entry of entries.filter(item=>item.origin==='default')) visible.set(entry.record.id,entry);
    for(const record of preferences()) visible.set(record.id,{record,origin:'user'});
    for(const entry of entries.filter(item=>item.origin==='project')) visible.set(entry.record.id,entry);
    if(cmd==='list') output([...visible.values()].filter(({record})=>!args[0] || record.type===args[0]).map(({record,origin})=>({...record,origin})));
    else {const r=visible.get(args[0]);if(!r)throw Error('Unknown record '+args[0]);output({...r.record,origin:r.origin});}
    return;
  }
  if(cmd==='audit'){output(await runAudit({screenshots:false}));return;}
  if(cmd==='refactor'){
    if(!project) throw Error('Run holz init in this project before reviewing changes.');
    const {inspectProject,projectReport,formatReview} = await import('../lib/onboarding.mjs');
    const {decide} = await import('../lib/relationship-decisions.mjs');
    const measurements = await inspectProject(root,values.route);
    if(args.length) {
      if(args.length!==2 || values.capture) throw Error('Supply one candidate ID and one action.');
      output(decide(root,measurements,args[0],args[1],values.reason));return;
    }
    const report = projectReport(root,measurements,values.evidence);
    if(values.capture) {
      const candidate = report.queue.find(item=>item.id===values.capture);
      if(!candidate) throw Error('This candidate is absent from the current review.');
      const evidence = await inspectProject(root,values.route,{captureScope:candidate.scope,captureOnly:true});
      const images=evidence.relationships.flatMap(sample=>sample.image ? [sample.image] : []);
      output({candidate,images,gaps:evidence.coverage?.gaps,warnings:evidence.warnings});
      if(!images.length) process.exitCode=1;
      return;
    }
    if(values.text) console.log(formatReview(report)); else output(report);
    return;
  }
  if(cmd==='review' || cmd==='concept' || cmd==='gallery'){
    if(cmd==='gallery' && !project) throw Error('Use holz init to start a project gallery, or holz review for a session');
    const store=evidenceRoot();
    const result=cmd==='review'?await runAudit({screenshots:!!values.render,mode:'computed'})
      :cmd==='concept'?await (await import('../lib/snapshot.mjs')).directions(root,args[0],args.slice(1),{storageRoot:store,viewport:conceptViewport(values.viewport)})
      :{groups:[]};
    const {serve}=await import('../lib/review.mjs');
    const {url}=await serve(store,result,{targetRoot:root,projectRoot:project,port:Number(values.port||0),gallery:cmd==='gallery',
      remember:rememberPreference,
      onDecision(record,lifetime){console.log(JSON.stringify({event:'decision',lifetime,decision:record}));}});
    console.log(url);return;
  }
  if(cmd==='check'){
    const {check}=await import('../lib/check.mjs');
    const {snapshot,accessibility,capture}=await import('../lib/snapshot.mjs');
    const decisions=[];
    if(values.decision){
      const receipt=readJSON(values.decision==='-'?0:path.resolve(values.decision));
      const record=receipt.decision || receipt;
      if(record.type!=='decision' || record.action!=='adopt' || !record.variantId || !record.groupId) throw Error('Expected an adopted review receipt');
      decisions.push(record);
    }
    const verifyTreatments=values.visual || decisions.some(d=>d.scopeMode!=='concept');
    const scoped = values.visual && project && list(root).some(r=>r.scopeMode==='relationship' && r.action==='adopt');
    const {inspectProject,projectReport} = await import('../lib/onboarding.mjs');
    const scopedAudit = scoped ? await inspectProject(root,values.route,{includeUniform:true}) : undefined;
    // Legacy style receipts may include static targets outside the relationship routes.
    const legacy = decisions.some(d=>d.scopeMode!=='concept') || (values.visual && project && list(root).some(r=>r.type==='decision' && r.scopeMode!=='concept'));
    const auditResult=verifyTreatments && (!scoped || legacy) ? await runAudit({includeUniform:true,mode:'computed'}) : undefined;
    const result=await check(root,{...values,decisions,auditResult});
    if(scopedAudit) {
      const report = projectReport(root,scopedAudit);
      result.relationshipDecisions = report.decisions;
      result.coverage.relationships = report.coverage;
      for(const item of report.decisions.filter(d=>d.action==='adopt' && d.status!=='fulfilled')) {
        result.findings.push({id:item.id,severity:'error',file:item.scope.route,message:'Adopted relationship is '+item.status});
      }
    }
    if(values.a11y){
      const cfg=config(root);
      if(values.route){cfg.sources=[];cfg.audit={...cfg.audit,routes:values.route};}
      const health=await accessibility(root,cfg);
      result.findings.push(...health.findings);result.a11yFixtures=health.scanned;
    }
    result.references=[];
    for(const d of decisions.filter(d=>d.scopeMode==='concept')){
      const fixture=d.fixture || d.usages?.[0]?.file || d.scope?.[0]?.file;
      if(!fixture)throw Error('Direction receipt is missing its fixture');
      const hash=createHash('sha256').update(await capture(root,fixture,{viewport:d.viewport})).digest('hex');
      result.references.push({id:d.id,hash,baseline:d.variantId,match:hash===d.variantId});
    }
    if(project && values.visual){
      for(const ref of list(root).filter(r=>r.type==='reference' && r.fixture && r.hash)) result.references.push(await snapshot(root,ref.id));
    }
    result.coverage.visual.baselinesCompared=result.references.filter(ref=>typeof ref.match==='boolean').length;
    for(const ref of result.references.filter(r=>r.match===false))result.findings.push({id:ref.id,severity:'error',message:'Reference image changed',file:ref.image});
    result.ok=!result.findings.some(f=>f.severity==='error');
    if(!project && !values.a11y && !decisions.length)result.note='No project rules or session decision selected. Use --a11y, --decision, or holz audit.';
    output(result);if(!result.ok)process.exitCode=1;return;
  }

  if(!project)throw Error('This command needs project memory. Run holz init in the target project.');
  switch(cmd){
    case 'put':output(put(root,readJSON(path.resolve(args[0]))));break;
    case 'tokens':output((await import('../lib/tokens.mjs')).importTokens(root,path.resolve(args[0]),args[1]));break;
    case 'inventory':output(await (await import('../lib/inventory.mjs')).inventory(root));break;
    case 'compare':output(await (await import('../lib/reference-gallery.mjs')).referenceGallery(root));break;
    case 'snapshot':{const result=await (await import('../lib/snapshot.mjs')).snapshot(root,args[0]);output(result);if(result.match===false)process.exitCode=1;break;}
    case 'approve':output((await import('../lib/snapshot.mjs')).approve(root,args[0],args[1]));break;
    case 'prefer':{const record=get(root,args[0]);if(record?.type!=='decision'||record.action!=='adopt')throw Error('Choose an adopted decision ID');output(await rememberPreference(record));break;}
    default:throw Error('Unknown command '+cmd+'\n'+help);
  }
}
run().catch(error=>{console.error('holz: '+error.message);process.exitCode=1;});
