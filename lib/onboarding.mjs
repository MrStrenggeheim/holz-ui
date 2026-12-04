import fs from 'node:fs';
import path from 'node:path';
import {sourceFiles} from './files.mjs';
import {playwright} from '../adapters/playwright.mjs';
import {config,list} from './store.mjs';
import {audit} from './audit.mjs';
import {reviewQueue} from './relationship-decisions.mjs';

// A shell rendered with scripts disabled has no evidence about the running UI.
export async function inspectProject(root, routes, extra = {}) {
  const cfg = config(root);
  const configured = routes || cfg.audit?.routes || cfg.routes || [];
  const options = {relationships: true, mode: 'computed', screenshots: false, ...extra};
  if (configured.length || cfg.audit?.baseURL || cfg.baseURL) {
    const desktop = cfg.audit?.viewport ?? {width:1280,height:800};
    const viewports = cfg.audit?.viewports ?? [desktop, {width:390,height:844}];
    const base = cfg.audit?.baseURL ?? cfg.baseURL;
    const liveRoutes = configured.map(r => typeof r==='string' ? {url:r} : {...r});
    for (const ref of list(root)) {
      if(ref.type!=='reference' || !ref.steps?.length || !/^https?:\/\//i.test(ref.fixture)) continue;
      const route = liveRoutes.find(r => new URL(r.url ?? r.path,base).href===ref.fixture);
      if(route && !route.states?.some(s=>s.name===ref.id)) {
        route.states=[...(route.states ?? []),{name:ref.id,steps:ref.steps,waitFor:ref.waitFor}];
      }
    }
    return audit(root, {...options, routes: liveRoutes, sources: [], viewports,
      themes: cfg.audit?.themes ?? ['light','dark']});
  }
  const files = sourceFiles(root, cfg.sources, file=>/\.html?$/i.test(file) || path.basename(file)==='package.json');
  const pages = files.filter(file => /\.html?$/i.test(file));
  const packages = files.filter(file => path.basename(file) === 'package.json');
  const scripted = pages.filter(file => {
    const html = fs.readFileSync(path.join(root, file), 'utf8');
    return /<script\b[^>]*(?:src\s*=|type\s*=\s*["']module)/i.test(html);
  });
  const fixtures = pages.filter(file => !scripted.includes(file));
  if (scripted.length || !fixtures.length || !playwright(root)) {
    return {relationships: [], coverage: {entryPages: pages, scripted, packages, browserAvailable: Boolean(playwright(root)),
      gaps: [scripted.length ? 'The application needs a running route to measure its rendered controls.'
        : !fixtures.length ? 'No renderable entry page was found.' : 'Chromium and Playwright are needed for measured evidence.']},
      next: 'Supply the normal landing URL with --route and optionally a second populated route.'};
  }
  return audit(root, {...options, sources: fixtures});
}

export function projectReport(root, result, evidence = false) {
  const report = reviewQueue(root, result);
  const screens = result.relationships.map(({route,state,theme,viewport,findings,observations,gaps,controls=[],focusGaps=[]}) => ({
    route,state,theme,viewport,controls:controls.length,focused:controls.filter(c=>c.focus).length,
    compared:observations.length,differences:findings.length,gaps,focusGaps
  }));
  const measured = screens.some(s => s.compared || s.controls);
  const gaps = result.coverage?.gaps?.length || screens.some(s=>s.gaps.length || s.focusGaps.length);
  const auditStatus = measured ? (gaps ? 'partial' : 'measured') : 'unmeasured';
  return {...report, auditCoverage: {status:auditStatus,...result.coverage,screens},
    ...(evidence && {measurements:result.relationships}), warnings: result.warnings, next: result.next};
}

// Summarize repeated samples for reading. Each decision still addresses one exact scope.
export function formatReview(report) {
  const groups = new Map();
  for (const item of report.queue) {
    const key = JSON.stringify([item.rule,item.scope.selectors,item.action]);
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(item);
  }
  const lines = [report.coverage.samples+' screen samples, '+groups.size+' distinct comparisons with findings. Coverage '+report.auditCoverage.status+'.'];
  for (const items of groups.values()) {
    const {scope,id,proposal,action} = items[0];
    lines.push('',(action ?? 'open')+' · '+proposal,scope.selectors.join(' ↔ '),
      items.length+' affected sample(s). Example '+scope.route+' · '+scope.state+' · '+scope.theme+' · '+scope.viewport.width+'×'+scope.viewport.height,
      'Candidate '+id);
  }
  for (const d of report.decisions) lines.push(d.status+' · '+d.id);
  if(report.next) lines.push(report.next);
  return lines.join('\n');
}
