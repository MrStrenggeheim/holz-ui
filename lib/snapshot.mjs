import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {list,put,validate} from './store.mjs';
import {evidenceDirectory} from '../adapters/evidence.mjs';
import {inside,sourceFiles} from './files.mjs';
import {playwright} from '../adapters/playwright.mjs';

const digest = value=>createHash('sha256').update(value).digest('hex');
function browserDriver(root) {
  const driver = playwright(root);
  if (!driver) throw Error('Install Playwright and Chromium to capture a comparison.');
  return driver;
}

async function withFixture(browser, root, fixture, options, inspect) {
  let url;
  if(/^https?:\/\//i.test(fixture)) {
    url = new URL(fixture);
    if(!['localhost','127.0.0.1','[::1]'].includes(url.hostname)) throw Error('Use a loopback fixture URL');
  } else url = pathToFileURL(inside(root,fixture));
  const page=await browser.newPage({viewport:options.viewport || {width:1080,height:720},colorScheme:options.theme==='dark'?'dark':'light',reducedMotion:'reduce'});
  try {
    await page.goto(url.href,{waitUntil:'load',timeout:20000});
    if(options.waitFor) await page.locator(options.waitFor).first().waitFor({timeout:15000});
    for(const step of options.steps || []) {
      const target=page.locator(step.selector);
      if(step.action==='click') await target.click();
      else if(step.action==='fill') await target.fill(step.value);
      else if(step.action==='press') await target.press(step.value);
      else throw Error('Unknown fixture step '+step.action);
    }
    await page.evaluate(()=>document.fonts.ready);
    return await inspect(page);
  } finally {await page.close();}
}

export async function capture(root,fixture,options={}) {
  const browser=await browserDriver(root).chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  try {return await withFixture(browser,root,fixture,options,page=>page.screenshot({animations:'disabled',timeout:15000}));}
  finally {await browser.close();}
}

export async function accessibility(root,cfg) {
  const req=createRequire(import.meta.url);
  const engine=req.resolve('axe-core/axe.min.js');
  const refs=list(root).filter(r=>r.type==='reference' && r.fixture);
  const fixtures=sourceFiles(root,cfg.sources || ['.']).filter(f=>/\.html?$/i.test(f)).map(f=>({fixture:f}));
  for(const route of cfg.audit?.routes || cfg.routes || []) {
    const r=typeof route==='string'?{path:route}:route;
    fixtures.push({...r,fixture:new URL(r.url || r.path,cfg.audit?.baseURL || cfg.baseURL).href});
  }
  const browser=await browserDriver(root).chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  try {
    const findings=[], scanned=[];
    for(const r of [...fixtures,...refs]) {
      const key=JSON.stringify([r.fixture,r.steps||[],r.theme,r.viewport,r.waitFor]);
      if(scanned.includes(key))continue;
      scanned.push(key);
      const violations=await withFixture(browser,root,r.fixture,r,async page=>{
        await page.addScriptTag({path:engine});
        return page.evaluate(async()=> (await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})).violations.map(v=>({id:v.id,help:v.help,helpUrl:v.helpUrl,nodes:v.nodes.map(n=>n.target)})));
      });
      for(const v of violations)findings.push({id:v.id,severity:'error',message:v.help,source:v.helpUrl,file:r.fixture,referenceId:r.id,targets:v.nodes});
    }
    return {findings,scanned:scanned.length};
  } finally {await browser.close();}
}

function reference(root,id) {
  const r=list(root).find(r=>r.id===id && r.type==='reference');
  if(!r) throw Error('Unknown reference '+id);
  return r;
}
export async function snapshot(root,id) {
  const r=reference(root,id);
  const bytes=await capture(root,r.fixture,r);
  const hash=digest(bytes);
  const dir=inside(root,'.holz/cache/snapshots');
  fs.mkdirSync(dir,{recursive:true});
  fs.writeFileSync(path.join(dir,id+'.png'),bytes);
  return {id,hash,baseline:r.hash || null,match:r.hash ? r.hash===hash : null,image:'.holz/cache/snapshots/'+id+'.png'};
}
export function approve(root,id,expected) {
  const record=reference(root,id);
  const bytes=fs.readFileSync(inside(root,'.holz/cache/snapshots/'+id+'.png'));
  const hash=digest(bytes);
  if(hash!==expected) throw Error('Approve the exact hash shown by holz snapshot');
  const image='.holz/references/'+hash+'.png';
  fs.mkdirSync(inside(root,'.holz/references'),{recursive:true});
  fs.writeFileSync(inside(root,image),bytes);
  return put(root,{...record,image,hash,approvedAt:new Date().toISOString()});
}
export async function directions(targetRoot,conceptId,fixtures,{storageRoot=targetRoot,viewport}={}) {
  if(fixtures.length<2 || fixtures.length>3) throw Error('Supply two or three HTML fixtures');
  validate({id:conceptId,type:'concept',title:conceptId});
  const variants=[];
  const directory=await evidenceDirectory(storageRoot,'directions');
  const browser=await browserDriver(targetRoot).chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  try {
    for(const fixture of fixtures) {
      const {bytes,styles}=await withFixture(browser,targetRoot,fixture,{viewport},async page=>{
        const styles=await page.evaluate(()=>{
          const result={};
          const samples=[['page',document.body],['heading',document.querySelector('h1,h2')],['action',document.querySelector('button,[role=button]')]];
          for(const [role,element] of samples) {
            if(!element) continue;
            const style=getComputedStyle(element);
            for(const key of ['color','background-color','font-size','font-weight','border-radius','padding-top','padding-left']) {
              result[role+'-'+key]=style.getPropertyValue(key);
            }
          }
          return result;
        });
        return {styles,bytes:await page.screenshot({animations:'disabled',timeout:15000})};
      });
      const hash=digest(bytes);
      const image='.holz/cache/directions/'+hash+'.png';
      fs.writeFileSync(path.join(directory,hash+'.png'),bytes);
      variants.push({id:hash,label:path.basename(fixture),viewport,styles,usages:[{file:fixture,label:path.basename(fixture),line:1,image}]});
    }
  } finally {await browser.close();}
  return {groups:[{id:conceptId,kind:'concept',role:'Design direction',variants}]};
}
