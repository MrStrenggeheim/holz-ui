#!/usr/bin/env node
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {init,list,put,context,get,config} from '../lib/store.mjs';
import {inventory} from '../lib/inventory.mjs';
import {check} from '../lib/check.mjs';
import {installAgent,linkUserSkill} from '../lib/install.mjs';
import {snapshot,approve,directions,accessibility} from '../lib/snapshot.mjs';

const help=`holz-ui · The agentic UI framework for consistent iteration

holz init [--agent] [--spec FILE]     Initialize the project and seed its rulebook
holz init --user                      Install personal defaults and portable agent skill
holz context "TASK" [--limit 8]        Return matching project records and related evidence
holz get ID | list [TYPE] | put RECORD.json    Browse or upsert a record
holz audit [--all] [--json]           Find differences between comparable usages
holz review [--port N]                Open local visual choices and persist decisions
holz concept ID A.html B.html         Compare two or three rendered design directions
holz check [--changed] [--visual] [--a11y] [--run]   Check records, source, decisions, journeys
holz gallery [--port N]               Open the project's gallery
holz tokens FILE THEME_ID              Import a design-token theme into the registry
holz snapshot ID                      Render a reference and compare its approved hash
holz compare                         Generate before/after reference comparison HTML
holz approve ID SHA256                Accept the reviewed screenshot into version control
holz prefer DECISION                  Save a preference for explicit reuse in other projects
holz demo DIR                         Create a working sample with three Save variants
All commands accept --root DIR. Use holz help for this list.`;

const {positionals,values}=parseArgs({allowPositionals:true,options:{
  root:{type:'string'},agent:{type:'boolean'},spec:{type:'string'},user:{type:'boolean'},
  limit:{type:'string'},port:{type:'string'},all:{type:'boolean'},changed:{type:'boolean'},
  json:{type:'boolean'},run:{type:'boolean'},visual:{type:'boolean'},help:{type:'boolean'},
  preferences:{type:'boolean'},render:{type:'boolean'},a11y:{type:'boolean'}
}});
const [cmd,...args]=positionals;
const base=path.resolve(values.root || process.cwd());
function discover() {
  let cursor=base;
  while(!fs.existsSync(path.join(cursor,'holz.config.json'))) {
    const parent=path.dirname(cursor);
    if(cursor===parent) throw Error('Run holz init in this project first');
    cursor=parent;
  }
  return cursor;
}
const dataDir=path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(),'.config'),'holz-ui');
const output=o=>console.log(JSON.stringify(o,null,2));
const json=f=>JSON.parse(fs.readFileSync(f,'utf8'));
function userInit() {
  fs.mkdirSync(path.join(dataDir,'skills/holz-ui'),{recursive:true});
  const cfg=path.join(dataDir,'config.json');
  if(!fs.existsSync(cfg)) fs.writeFileSync(cfg,'{}\n');
  fs.copyFileSync(fileURLToPath(new URL('../integration/skills/holz-ui/SKILL.md',import.meta.url)),path.join(dataDir,'skills/holz-ui/SKILL.md'));
  if(values.agent) linkUserSkill(os.homedir(),path.join(dataDir,'skills/holz-ui'));
  console.log(dataDir);
}
function initialize(root) {
  fs.mkdirSync(root,{recursive:true});
  init(root);
  const ignored=path.join(root,'.holz/.gitignore');
  if(!fs.existsSync(ignored)) fs.writeFileSync(ignored,'cache/\nindex.sqlite*\n');
  if(values.agent) installAgent(root);
  if(values.spec) {
    const body=fs.readFileSync(path.resolve(values.spec),'utf8');
    const prior=list(root).find(r=>r.id==='product-concept');
    if(!prior || prior.body!==body) {
      const id=prior?'brief-'+createHash('sha256').update(body).digest('hex').slice(0,16):'product-concept';
      if(!list(root).some(r=>r.id===id)) put(root,{id,type:'concept',title:'Product design brief',status:'draft',body,links:prior?[prior.id]:[]});
    }
  }
  if(values.preferences && fs.existsSync(path.join(dataDir,'preferences'))) {
    for(const f of fs.readdirSync(path.join(dataDir,'preferences'))) {
      const r=json(path.join(dataDir,'preferences',f));
      if(!list(root).some(x=>x.id===r.id)) put(root,r);
    }
  }
}
async function run() {
  if(values.help || !cmd || cmd==='help'){console.log(help);return;}
  if(cmd==='init'){if(values.user) userInit();else {initialize(base);output({root:base,...await inventory(base)});}return;}
  if(cmd==='demo'){
    if(!args[0]) throw Error('Supply a new demo directory');
    const target=path.resolve(base,args[0]);
    if(fs.existsSync(target)&&fs.readdirSync(target).length) throw Error('Demo requires an empty destination');
    fs.cpSync(fileURLToPath(new URL('../examples/workbench',import.meta.url)),target,{recursive:true});
    initialize(target);
    put(target,{id:'saving',type:'concept',title:'Save work across editors',body:'A consistent save treatment should be recognizable in every editor.'});
    put(target,{id:'save-button',type:'component',title:'Save control',file:'index.html',role:'save',links:['saving']});
    put(target,{id:'workbench-reference',type:'reference',title:'Workbench at rest',fixture:'index.html',links:['save-button']});
    console.log(target);return;
  }
  const root=discover();
  switch(cmd) {
    case 'tokens':{const {importTokens}=await import('../lib/tokens.mjs');output(await importTokens(root,path.resolve(args[0]),args[1]));break;}
    case 'get':{const r=get(root,args[0]);if(!r)throw Error('Unknown record '+args[0]);output(r);break;}
    case 'inventory':output(await inventory(root));break;
    case 'list':output(list(root).filter(r=>!args[0] || r.type===args[0]));break;
    case 'put':output(put(root,json(path.resolve(args[0]))));break;
    case 'context':output(context(root,args.join(' '),Number(values.limit||8)));break;
    case 'compare':{const {referenceGallery}=await import('../lib/reference-gallery.mjs');output(await referenceGallery(root));break;}
    case 'snapshot':{const result=await snapshot(root,args[0]);output(result);if(result.match===false)process.exitCode=1;break;}
    case 'approve':output(approve(root,args[0],args[1]));break;
    case 'prefer':{
      const r=list(root).find(r=>r.type==='decision' && r.action==='adopt' && r.id===args[0]);
      if(!r)throw Error('Choose an adopted decision ID');
      const pref={id:'pref-'+r.id,type:'guideline',title:r.title,styles:r.styles,role:r.role,why:r.why,originDecision:r.id};
      const dir=path.join(dataDir,'preferences');fs.mkdirSync(dir,{recursive:true});
      fs.writeFileSync(path.join(dir,pref.id+'.json'),JSON.stringify(pref,null,2)+'\n');output(pref);break;
    }
    case 'check':{
      const auditResult=values.visual?await runAudit(root,{includeUniform:true,mode:'computed'}):undefined;
      const result=await check(root,{...values,auditResult});
      if(values.a11y) {
        const resultA11y=await accessibility(root,config(root));result.findings.push(...resultA11y.findings);result.a11yFixtures=resultA11y.scanned;if(resultA11y.findings.length)result.ok=false;
      }
      if(values.visual) {
        result.references=[];
        for(const ref of list(root).filter(r=>r.type==='reference' && r.fixture && r.hash)) {
          const render=await snapshot(root,ref.id);
          result.references.push(render);
          if(!render.match){result.ok=false;result.findings.push({id:ref.id,severity:'error',message:'Reference image changed',file:render.image});}
        }
      }
      output(result);if(!result.ok)process.exitCode=1;break;
    }
    case 'audit':{const result=await runAudit(root);output(result);break;}
    case 'review':case 'concept':case 'gallery':{
      const result=cmd==='concept'?await directions(root,args[0],args.slice(1)):cmd==='review'?await runAudit(root,{screenshots:true,mode:'computed'}):{groups:[]};
      const {serve}=await import('../lib/review.mjs');
      const {url}=await serve(root,result,{port:Number(values.port||0),gallery:cmd==='gallery'});
      console.log(url);break;
    }
    default:throw Error('Unknown command '+cmd+'\n'+help);
  }
}
async function runAudit(root,extra={}) {
  const {audit}=await import('../lib/audit.mjs');
  return audit(root,{cache:!values.all,...(values.render?{mode:'computed',screenshots:true}:{}),...extra});
}
run().catch(e=>{console.error('holz: '+e.message);process.exitCode=1;});
