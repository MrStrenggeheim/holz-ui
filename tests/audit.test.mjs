import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, mkdtemp, writeFile, readFile, rm, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { audit } from '../lib/audit.mjs';
import { measureRelationships } from '../lib/relationships.mjs';
import { playwright } from '../adapters/playwright.mjs';
import { capture, directions } from '../lib/snapshot.mjs';
import { init } from '../lib/store.mjs';
import { inspectProject } from '../lib/onboarding.mjs';
import { reviewQueue, decide } from '../lib/relationship-decisions.mjs';

async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'holz-audit-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'holz.config.json'), JSON.stringify({sources: ['.']}));
  return root;
}

test('source observations preserve references and distinguish evidence from measurements', async t => {
  const root = await fixture(t);
  const html = '<!-- <button>fake</button> -->\n<script>"<button>fake</button>"</script>\n' +
    '<button\n data-holz-role="save" class="one">First &amp; last</button>\n' +
    '<button data-holz-role="save" style="color:blue">Next</button>\n<a href="/">Home</a>';
  await writeFile(path.join(root, 'index.html'), html);
  await writeFile(path.join(root, 'app.css'), '.one{color:red}');
  const source = () => audit(root, { mode: 'source' });
  const first = await source();
  assert.equal(first.mode, 'source');
  assert.equal(first.groups.length, 1);
  const [a, b] = first.groups[0].variants;
  assert.equal(a.evidence, 'source');
  assert.deepEqual(a.styles, {});
  assert.deepEqual(a.usages, [{file:'index.html',label:'First & last',line:3}]);
  assert.equal(b.usages[0].line, 5);
  assert.equal((await source()).cache.hits, 1);
  await writeFile(path.join(root, 'app.css'), '.one{color:tan}');
  assert.equal((await source()).cache.misses, 1);
  assert.equal((await audit(root, { mode: 'source', all: true })).cache.hits, 0);
});

const available = Boolean(playwright(process.cwd()));
test('relationships retain measured failures, repaired states and unreachable hover targets', {skip: !available}, async t => {
  const browser = await playwright(process.cwd()).chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<!doctype html><style>
    main { display: flex; align-items: start; }
    header, nav { display: flex; padding: 8px; height: 24px; min-width: 120px; }
    nav { height: 36px; }
    nav button { border-radius: 50%; }
    header:hover { background: silver; }
    .fixed nav button { border-radius: inherit; }
    .fixed nav { height: 24px; }
    .fixed header button:hover { background: navy; }
  </style>
  <main><section><nav role="toolbar"><a href="#go">Go</a><button>Run</button></nav></section>
  <aside><section><header id="row" draggable="true"><button data-holz-key="more:1">More</button></header></section></aside></main>
  <main><aside><nav id="article-tree" style="height:230px">Contents</nav></aside>
  <article><header><nav id="crumbs">Location</nav></header></article></main>
  <ul><li><button>Ordinary item</button></li></ul>
  <div role="button" style="display:inline-flex"><button>Full coverage</button></div>`);
  const first = await measureRelationships(page);
  const rules = ['aligned-sibling-bands', 'nested-interactive-hover', 'toolbar-radius'];
  const inScope = observation => rules.includes(observation.rule);
  assert.deepEqual(first.findings.filter(inScope).map(f => f.rule).sort(), rules, JSON.stringify(first));
  assert.equal(first.gaps.length, 1);
  assert.equal(first.gaps[0].state, 'parentHover');
  for (const {proposal, ...finding} of first.findings) {
    assert.ok(proposal);
    assert.ok(first.observations.some(o => o.rule === finding.rule && !o.passes));
    for (const selector of finding.selectors) assert.equal(await page.locator(selector).count(), 1);
  }
  const band = first.observations.find(o => o.rule === 'aligned-sibling-bands');
  assert.ok(band.selectors.includes('#row'));
  assert.ok(first.observations.every(o => !o.selectors.includes('#article-tree')));
  assert.notEqual(band.measurements.boxes[0].bottom, band.measurements.boxes[1].bottom);
  await page.evaluate(() => document.body.classList.add('fixed'));
  const repaired = await measureRelationships(page);
  assert.deepEqual(repaired.findings.filter(inScope), []);
  assert.deepEqual(repaired.observations.filter(inScope).map(o => o.rule).sort(), rules);
  for (const observation of repaired.observations.filter(inScope)) {
    assert.equal(observation.passes, true);
    assert.deepEqual(observation.selectors, first.findings.find(f => f.rule === observation.rule).selectors);
  }
  const hover = repaired.observations.find(o => o.rule === 'nested-interactive-hover').measurements;
  assert.notDeepEqual(hover.rest.parent, hover.parentHover.parent);
  assert.notDeepEqual(hover.parentHover.child, hover.childHover.child);
  assert.deepEqual(hover.parentHover.parent, hover.childHover.parent);
  await page.evaluate(() => {
    const parent = document.querySelector('#row');
    parent.draggable = false;
    parent.style.cursor = 'grab';
  });
  const cursorParent = await measureRelationships(page);
  assert.ok(cursorParent.observations.some(o => o.rule === 'nested-interactive-hover' && o.selectors[0] === '#row'));
});

test('source-only scan honors target config and creates storage only for explicit caching', async t => {
  const root = await fixture(t);
  const storageRoot = path.join(await fixture(t), 'evidence');
  await writeFile(path.join(root, 'holz.config.json'), JSON.stringify({
    sources: ['one.html'], audit: {render: true, routes: ['/live'], screenshots: true}
  }));
  await writeFile(path.join(root, 'one.html'), '<button>Save</button>');
  await writeFile(path.join(root, 'two.html'), '<button>Ignore</button>');
  const options = {storageRoot, sourceOnly: true, includeUniform: true};
  const result = await audit(root, options);
  assert.equal(result.mode, 'source');
  assert.deepEqual(result.groups[0].variants[0].usages, [{file:'one.html',label:'Save',line:1}]);
  await assert.rejects(access(storageRoot), {code:'ENOENT'});
  await audit(root, {...options, cache:true});
  assert.equal((await audit(root, {...options, cache:true})).cache.hits, 1);
  await assert.rejects(access(path.join(root, '.holz')), {code:'ENOENT'});
});

test('external direction captures survive project initialization and match the selected fixture', {skip: !available}, async t => {
  const root = await fixture(t);
  const storageRoot = await fixture(t);
  const fixtures = ['a.html', 'b.html'];
  for (const file of fixtures) await writeFile(path.join(root, file), '<h1>' + file + '</h1>');
  const { groups } = await directions(root, 'layout', fixtures, {storageRoot});
  await assert.rejects(access(path.join(root, '.holz')), {code:'ENOENT'});
  init(root);
  const hash = bytes => createHash('sha256').update(bytes).digest('hex');
  const variants = groups[0].variants;
  assert.notEqual(variants[0].id, variants[1].id);
  for (const [i, variant] of variants.entries()) {
    const [usage] = variant.usages;
    assert.equal(usage.file, fixtures[i]);
    assert.equal(usage.image, '.holz/cache/directions/' + variant.id + '.png');
    assert.equal(hash(await readFile(path.join(storageRoot, usage.image))), variant.id);
  }
  assert.equal(hash(await capture(root, variants[0].usages[0].file)), variants[0].id);
});

test('workbench demo renders three Save treatments', {skip: !available}, async t => {
  const root = await fixture(t);
  const html = await readFile(new URL('../examples/workbench/index.html', import.meta.url));
  await writeFile(path.join(root, 'index.html'), html);
  const { groups } = await audit(root, { render: true });
  const save = groups.find(group => group.role === 'save');
  assert.equal(save.variants.length, 3);
  assert.deepEqual(groups.map(group => group.role), ['save']);
  assert.equal(new Set(save.variants.map(v => v.styles['background-color'])).size, 3);
});

test('computed variants survive convergence, imported CSS invalidates only its consumers', {skip: !available}, async t => {
  const root = await fixture(t);
  await writeFile(path.join(root,'index.html'), '<link rel="stylesheet" href="/app.css">\n' +
    '<button class="a">One</button>\n<button class="b">Two</button>\n<button class="same">Three</button>');
  await writeFile(path.join(root,'other.html'), '<h1>Other</h1>');
  await writeFile(path.join(root,'app.css'), '@import "./theme.css";');
  const theme = path.join(root,'theme.css');
  await writeFile(theme, '.a,.same{color:red}.b{color:blue}');
  const storageRoot = await fixture(t);
  await writeFile(path.join(storageRoot,'holz.config.json'), JSON.stringify({sources:[]}));
  const opts = { storageRoot, render:true, screenshots:true, properties:['color'] };
  const first = await audit(root, opts);
  const group = first.groups[0];
  assert.equal(group.variants.length, 2);
  const [a,b] = group.variants;
  assert.equal(a.styles.color,'rgb(255, 0, 0)');
  assert.deepEqual(a.usages.map(u=>u.line),[2,4]);
  await assert.rejects(access(path.join(root, '.holz')), {code:'ENOENT'});
  const image = path.join(storageRoot,b.usages[0].image);
  assert.match(b.usages[0].image,/^\.holz\/cache\//);
  assert.equal((await readFile(image)).subarray(1,4).toString(),'PNG');
  assert.equal((await audit(root, opts)).cache.hits, 2);
  await unlink(image);
  assert.equal((await audit(root, opts)).cache.hits, 1);
  await writeFile(theme, 'button{color:blue}');
  const ordinary = await audit(root, opts);
  assert.deepEqual(ordinary.groups, []);
  assert.equal(ordinary.cache.misses, 1);
  const all = await audit(root, {...opts,includeUniform:true});
  const uniform = all.groups.find(g => g.role === 'button');
  assert.equal(uniform.id,group.id);
  assert.equal(uniform.variants[0].id,b.id);
  assert.equal(uniform.variants[0].usages.length,3);
});

test('live routes measure current DOM and report the URL when source location is unknown', {skip: !available}, async t => {
  const root = await fixture(t);
  let color = 'red';
  const server = createServer((_req,res) => {
    res.writeHead(200, {'content-type':'text/html'});
    res.end('<body><script>setTimeout(()=>{document.body.innerHTML=\'<button style="color:' +
      color + '">Ready</button>\'},25)</script>');
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  await writeFile(path.join(root,'holz.config.json'),JSON.stringify({sources:[],audit:{
    baseURL, routes:[{path:'/work',waitFor:'button'}], properties:['color']
  }}));
  const run = () => audit(root,{includeUniform:true});
  const a = (await run()).groups[0].variants[0];
  assert.deepEqual(a.usages,[{file:baseURL+'/work',label:'Ready',line:null}]);
  color = 'blue';
  const b = (await run()).groups[0].variants[0];
  assert.notEqual(a.id,b.id);
  assert.equal(b.styles.color,'rgb(0, 0, 255)');
});

test('relationship reads follow same-origin redirects and isolate fixture actions', {skip: !available}, async t => {
  const root = await fixture(t);
  async function listen(server) {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
    return 'http://127.0.0.1:' + server.address().port;
  }
  const offOrigin = [];
  const external = await listen(createServer((req, res) => { offOrigin.push(req.url); res.end(); }));
  const requests = [];
  const server = createServer((req, res) => {
    requests.push(req.method + ' ' + req.url);
    if (req.url === '/' || req.url === '/away') {
      res.writeHead(307, {location: req.url === '/' ? '/fixture/' : external + '/private'});
    } else if (req.url === '/fixture/') {
      res.writeHead(200, {'content-type':'text/html'});
      res.write(`<input id="query"><nav hidden><button id="a">A</button><button>B</button></nav>
        <a href="item">item</a><a href="another">another</a><button hidden id="retry">Retry</button>
        <script>
        document.querySelector('input').onkeydown = event => {
          if (event.key === 'Enter' && event.target.value === 'fixture') document.querySelector('nav').hidden = false;
        };
        const ws = new WebSocket(location.origin.replace('http:', 'ws:') + '/socket');
        Promise.all([fetch('/api/changes?since=42').then(response => document.querySelector('#retry').hidden = response.status !== 503),
          fetch('/head', {method:'HEAD'}), fetch('/write', {method:'POST'}).catch(() => {}),
          new Promise(resolve => ws.onclose = resolve)]).then(() => document.body.id = 'ready');
        </script>`);
    }
    res.end();
  });
  server.on('upgrade', (req, socket) => { requests.push('upgrade ' + req.url); socket.destroy(); });
  const baseURL = await listen(server);
  const viewport = {width: 480, height: 640};
  const report = await audit(root, {
    relationships: true, baseURL, viewport, screenshots: true, maxDiscoveredRoutes: 1,
    routes: [{path:'/', waitFor:'#ready', states:[{name:'entered', steps:[
      {action:'fill', selector:'#query', value:'fixture'}, {action:'press', selector:'#query', value:'Enter'}
    ], waitFor:'#a'}, {name:'service-error', readResponses:[{path:'/api/changes', status:503}],
      waitFor:'#retry'}]}, '/away'],
    captureScope: {route:baseURL + '/fixture/', state:'entered', viewport, theme:'light', selectors:['#a']}
  });
  const {relationships, coverage} = report;
  const entered = relationships.find(sample => sample.state === 'entered');
  assert.equal(entered.route, baseURL + '/fixture/');
  const serviceError = relationships.find(sample => sample.state === 'service-error');
  assert.ok(serviceError.controls.some(control => control.selector === '#retry'));
  assert.ok(!entered.controls.some(control => control.selector === '#retry'));
  assert.ok(serviceError.gaps.some(gap => gap.reason.includes('Blocked POST')));
  assert.equal(requests.filter(request => request === 'GET /api/changes?since=42').length, 2);
  assert.ok(entered.observations.length > 0);
  assert.ok(entered.gaps.some(gap => gap.reason.includes('Blocked POST')));
  assert.ok(entered.gaps.some(gap => gap.reason.includes('Blocked WebSocket')));
  assert.equal(relationships.filter(sample => sample.image).length, 1);
  const png = await readFile(path.join(root, entered.image));
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [viewport.width, viewport.height]);
  assert.ok(relationships.find(sample => sample.route.endsWith('/away')).gaps.some(gap =>
    gap.reason.includes('Blocked redirect') && gap.reason.includes(external)));
  assert.deepEqual(coverage.discoveredLinks, [baseURL + '/fixture/item', baseURL + '/fixture/another']);
  assert.ok(requests.includes('HEAD /head'));
  assert.ok(requests.includes('GET /fixture/item'));
  assert.ok(!requests.some(request => /write|socket|another/.test(request)));
  assert.deepEqual(offOrigin, []);
});

test('configured painted seams share a read-only replay of the exact fixture state', {skip: !available}, async t => {
  const root = await fixture(t);
  const requests = [];
  let repaired = false;
  let flattenAt2x = false;
  const server = createServer((req, res) => {
    requests.push(req.method + ' ' + req.url);
    res.setHeader('content-type','text/html');
    res.end(`<style>
      body {margin:0;background:white;color:black}
      main {display:flex;margin-bottom:16px} section {position:relative;width:100px;height:44px;background:white}
      section::after {content:"";position:absolute;inset:auto 0 0;height:1px;background:black}
      #thick::after {height:3px;bottom:-1px}
      #double::after {box-shadow:0 -3px black}
      @media (prefers-color-scheme:dark) and (width:420px) {
        .shift #middle::after {bottom:${repaired ? 0 : 1}px;background:#f4f4f4}
      }
      ${flattenAt2x ? '@media (min-resolution:2dppx) {.shift #middle::after {bottom:0}}' : ''}
    </style>
    <main><section id="west"></section><section id="middle"></section><section id="east"></section></main>
    <main><section id="thin"></section><section id="thick"></section><section id="double"></section></main>
    <button id="activate">Activate</button>
    <script>
      fetch('/api/state').then(r => document.body.dataset.state = r.status);
      activate.onclick = () => {
        if (document.body.dataset.state === '503') document.body.classList.add('shift');
        fetch('/write', {method:'POST'}).catch(() => {});
      };
    </script>`);
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
  const baseURL = 'http://127.0.0.1:' + server.address().port;
  const pairs = [['#west','#middle'], ['#middle','#east'], ['#thin','#thick'], ['#thick','#double']];
  const route = {path:'/fixture', paintedEdges:pairs, waitFor:'body[data-state]',
    states:[{name:'interrupted', minWidth:420, readResponses:[{path:'/api/state',status:503}],
      steps:[{action:'click',selector:'#activate'}], waitFor:'body.shift'},
      {name:'desktop-only', minWidth:421, waitFor:'#desktop-control'}]};
  init(root);
  await writeFile(path.join(root,'holz.config.json'),JSON.stringify({
    audit:{baseURL, routes:[route], viewports:[{width:420,height:240}], themes:['dark']}
  }));
  const run = () => inspectProject(root,[baseURL+'/fixture']);
  const report = await run();
  const seam = item => item.rule === 'painted-edge-continuity';
  const baseline = report.relationships.find(sample => sample.route.endsWith('/fixture') && sample.state==='default');
  assert.equal(baseline.observations.filter(seam).filter(item => item.passes).length,2);
  const thickness = baseline.findings.find(item => item.selectors[0]==='#thin');
  assert.ok(thickness,JSON.stringify(baseline.gaps));
  assert.equal(thickness.measurements.offsetCssPx,0);
  assert.deepEqual(thickness.measurements.thicknesses,[1,3]);
  assert.ok(baseline.gaps.some(item => item.selectors?.includes('#double')));
  assert.ok(!report.relationships[0].observations.some(seam));
  const queue = reviewQueue(root,report).queue.filter(item => seam(item) && item.selectors.includes('#middle'));
  assert.equal(queue.length,2,JSON.stringify(report.relationships.at(-1).gaps));
  for (const candidate of queue) {
    assert.equal(candidate.measurements.deviceScaleFactor,2);
    assert.equal(candidate.measurements.initial.deviceScaleFactor,1);
    assert.deepEqual(candidate.scope.selectors,candidate.selectors);
  }
  assert.equal(requests.filter(r => r==='GET /fixture').length,3);
  assert.equal(requests.filter(r => r==='GET /api/state').length,2);
  assert.ok(!requests.some(r => r.startsWith('POST ')));
  decide(root,report,queue[0].id,'adopt');
  repaired = true;
  const after = await run();
  const decision = reviewQueue(root,after).decisions[0];
  assert.equal(decision.id,queue[0].id);
  assert.equal(decision.status,'fulfilled');
  for (const sample of [decision.currentMeasurements.initial,decision.currentMeasurements]) {
    assert.equal(sample.offsetCssPx,0);
    assert.deepEqual(sample.thicknesses,[1,1]);
  }
  assert.equal(requests.filter(r => r==='GET /fixture').length,6);
  repaired = false;
  flattenAt2x = true;
  const ambiguous = await run();
  assert.equal(reviewQueue(root,ambiguous).decisions[0].status,'unverified');
  assert.ok(ambiguous.relationships.at(-1).gaps.some(item => item.rule === 'painted-edge-continuity' &&
    item.measurements?.initial.deviceScaleFactor === 1 && item.measurements.deviceScaleFactor === 2));
});

test('painted edges measure wrapper paint independently of boxes and share one screenshot per state', {skip: !available}, async t => {
  const {measurePaintedEdges} = await import('../lib/painted-edges.mjs');
  const browser = await playwright(process.cwd()).chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined
  });
  t.after(() => browser.close());
  for (const scale of [1, 1.5, 2]) {
    const page = await browser.newPage({deviceScaleFactor:scale, viewport:{width:480,height:240}});
    await page.setContent(`<style>
      main {display:flex; margin-top:24px} .wrap {position:relative}
      section {height:32px;width:120px;background:#eee} #b {background:#323232}
      .wrap::after {content:"";position:absolute;bottom:0;left:0;right:0;height:2px;background:#777}
      .shift .wrap:nth-child(2)::after {transform:translateY(2px)}
    </style><main><div class="wrap"><section id="a">Alpha</section></div>
    <div class="wrap"><section id="b">Beta</section></div><div class="wrap"><section id="c">Gamma</section></div></main>`);
    let shots = 0;
    const screenshot = page.screenshot.bind(page);
    page.screenshot = options => { shots++; return screenshot(options); };
    const pairs = [['#a','#b'],['#b','#c']];
    const aligned = await measurePaintedEdges(page,pairs);
    assert.deepEqual(aligned.observations.map(o => o.status), ['aligned','aligned']);
    assert.equal(shots,1);
    await page.locator('main').evaluate(el => el.classList.add('shift'));
    const shifted = await measurePaintedEdges(page,pairs);
    assert.equal(shots,2);
    assert.deepEqual(shifted.findings.map(f => f.selectors),pairs);
    assert.deepEqual(shifted.findings.map(f => f.measurements.offsetCssPx),[2,-2]);
    for (const [i,f] of shifted.findings.entries()) {
      assert.deepEqual(f.measurements.boxes,aligned.observations[i].measurements.boxes);
      assert.deepEqual(f.measurements.thicknesses,[2,2]);
      assert.equal(f.measurements.deviceScaleFactor,scale);
      for (const side of f.measurements.sides) {
        assert.equal(side.thicknessDevicePx,2*scale);
        assert.equal(side.centerDevicePx,side.centerCssPx*scale);
      }
    }
    await page.close();
  }
});

test('painted edges report ambiguous, obscured and faint paint without confirming continuity', {skip: !available}, async t => {
  const {measurePaintedEdges} = await import('../lib/painted-edges.mjs');
  const browser = await playwright(process.cwd()).chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<style>
    main {display:flex} section {position:relative;width:120px;height:40px;background:white}
    section::after {content:"";position:absolute;inset:auto 0 0;height:1px;background:#777}
    .weak #a::after {background:#fcfcfc}
    .muted #a::after {background:#f4f4f4}
    .obscured aside {position:absolute;left:8px;top:8px;width:120px;height:40px;background:white;border-bottom:1px solid black}
    .double #a::after {box-shadow:0 -3px #666}
    .vary #a::after {right:50%} .vary #a {background:linear-gradient(to top,white 2px,#777 2px 3px,white 3px)}
    .thick #a::after {height:3px;bottom:-1px}
    .shift #a::after {bottom:-1px}
  </style><main><section id="a"></section><section id="b"></section></main><aside></aside>`);
  const run = async state => {
    await page.locator('body').evaluate((el,cls) => { el.className = cls; },state);
    return measurePaintedEdges(page,[['#a','#b']]);
  };
  for (const state of ['obscured','weak','double','vary']) {
    const result = await run(state);
    assert.equal(result.observations[0].status,'inconclusive',state);
    assert.equal(result.observations[0].passes,null);
    assert.equal(result.gaps.length,1);
    assert.equal(result.findings.length,0);
  }
  for (const [state,status] of [['muted','aligned'],['shift','offset']]) {
    const result = await run(state);
    assert.equal(result.observations[0].status,status);
    assert.equal(result.observations[0].needsConfirmation,true);
    assert.equal(result.findings.length,0);
    assert.equal(result.observations[0].passes,null);
  }
  const thick = await run('thick');
  assert.equal(thick.findings[0].status,'thickness-mismatch');
  assert.deepEqual(thick.findings[0].measurements.thicknesses,[3,1]);
  assert.equal(thick.findings[0].measurements.offsetCssPx,0);
  const invalid = await measurePaintedEdges(page,[['section','#b'],['#b','#a'],['[','#b']]);
  assert.equal(invalid.gaps.length,3);
  assert.equal(invalid.findings.length,0);
});

test('weak aligned paint requires an independently aligned 2× render', {skip: !available}, async t => {
  const {inspectPaintedEdges} = await import('../adapters/painted-edge-audit.mjs');
  const browser = await playwright(process.cwd()).chromium.launch({
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined
  });
  t.after(() => browser.close());
  const html = '<style>main{display:flex}section{width:128px;height:40px;background:#eee;border-bottom:1px solid #e3e3e3}</style>' +
    '<main><section id="left"></section><section id="right"></section></main>';
  const page = await browser.newPage();
  await page.setContent(html);
  const entry = {observations:[],findings:[],gaps:[]};
  let replays = 0;
  await inspectPaintedEdges(entry,page,[['#left','#right']],async measure => {
    replays++;
    const repeat = await browser.newPage({deviceScaleFactor:2});
    await repeat.setContent(html);
    return measure(repeat);
  });
  assert.equal(replays,1);
  assert.deepEqual(entry.gaps,[]);
  assert.deepEqual(entry.findings,[]);
  assert.equal(entry.observations[0].passes,true);
  assert.equal(entry.observations[0].measurements.initial.deviceScaleFactor,1);
  assert.equal(entry.observations[0].measurements.deviceScaleFactor,2);
});

test('family comparison traces a spacing difference introduced by a host and clears it after repair',
  {skip:!available}, async t=>{
    const root=await fixture(t);
    const card='<section data-component="card"><header>Preview</header><div class="body"><nav><a href="#">Read</a></nav></div></section>';
    const page=(hostStyle)=>'<style>.body{padding:10px} a{display:block}'+hostStyle+'</style><aside id="rail">'+card+'</aside><main id="reading">'+card+'</main>';
    const measure=async style=>{
      await writeFile(path.join(root,'index.html'),page(style));
      const result=await audit(root,{relationships:true,sources:['index.html']});
      const {projectReport}=await import('../lib/onboarding.mjs');
      return projectReport(undefined,result).familyReview.find(group=>group.family==='card');
    };
    const differing=await measure('main .body nav{margin-top:8px}');
    assert.deepEqual(new Set(differing.locations),new Set(['rail','reading']));
    assert(differing.differences.some(value=>value.includes('firstContentInset')));
    const shared=await measure('');
    assert.deepEqual(shared.differences,[]);
  });

test('rendered peer edges follow focus paint across separate hosts and remeasure its repair',
  {skip:!available}, async t => {
    const {measurePeerEdges} = await import('../lib/peer-edges.mjs');
    const browser = await playwright(process.cwd()).chromium.launch({
      executablePath:process.env.CHROMIUM_EXECUTABLE || undefined
    });
    t.after(() => browser.close());
    const page = await browser.newPage({viewport:{width:520,height:280},deviceScaleFactor:2});
    const pane = id => `<section id="${id}"><nav class="tabs"><button class="active">Open</button>
      <button>Closed</button></nav></section>`;
    await page.setContent(`<style>
      section {position:relative;margin:20px} nav {display:flex;background:#eee;border-bottom:1px solid #888}
      button {position:relative;width:90px;height:40px;border:0;outline:0;background:#fff}
      .active::before {content:"";position:absolute;inset:0 0 auto;height:2px;background:#075aca}
      section:focus-within::after, section:focus-within::before {content:"";position:absolute;
        z-index:1;pointer-events:none;background:#555;height:1px;left:0}
      section:focus-within::after {right:0;bottom:0}
      section:focus-within::before {width:32px;top:0}
      .repaired section::after,.repaired section::before {display:none}
    </style>` + pane('first') + pane('second'));
    let shots = 0;
    const screenshot = page.screenshot.bind(page);
    page.screenshot = options => { shots++; assert.equal(options.fullPage,false); return screenshot(options); };
    const markup = await page.content();
    const baseline = await measurePeerEdges(page);
    assert.deepEqual(baseline.observations.map(o => o.passes),[true,true]);
    for (const [i,id] of ['first','second'].entries()) {
      await page.locator('#'+id+' .active').focus();
      const {findings,gaps} = await measurePeerEdges(page);
      assert.deepEqual(gaps,[]);
      assert.deepEqual(findings.map(f => f.rule),['peer-strip-bottom-edge','peer-selected-top-edge']);
      for (const [j,finding] of findings.entries()) {
        assert.deepEqual(finding.measurements.sides.map(s => s.box),baseline.observations[j].measurements.sides.map(s => s.box));
        for (const selector of finding.selectors) assert.equal(await page.locator(selector).count(),1);
        const samples = finding.measurements.sides[i].profiles;
        assert.equal(samples[0][0].join(','),'85,85,85');
        assert.equal(samples[2][0].join(','), j===0 ? '85,85,85' : '7,90,202');
      }
    }
    await page.locator('body').evaluate(el => el.classList.add('repaired'));
    const repaired = await measurePeerEdges(page);
    assert.deepEqual(repaired,baseline);
    assert.equal(shots,4);
    await page.locator('nav').evaluateAll(nodes => nodes.forEach(el => {
      el.dataset.component='switcher'; el.removeAttribute('class');
    }));
    await page.locator('#second').evaluate(el => el.style.transform='translateX(140px)');
    const clipped = await measurePeerEdges(page);
    assert.equal(clipped.gaps[0].rule,'peer-strip-bottom-edge');
    assert.equal(clipped.observations[0].measurements.family,'switcher');
    assert.equal(clipped.observations[0].passes,null);
    assert.equal(clipped.findings.length,0);
    await page.locator('#second').evaluate(el => el.remove());
    assert.deepEqual(await measurePeerEdges(page),{findings:[],observations:[],gaps:[]});
    assert.equal(shots,5);

    const root = await fixture(t);
    let html = markup;
    const server = createServer((req,res) => {
      res.setHeader('content-type','text/html');
      res.end(html);
    });
    await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
    t.after(() => new Promise(resolve => {server.close(resolve); server.closeAllConnections();}));
    const route = {url:'http://127.0.0.1:'+server.address().port+'/', states:[{name:'focused',
      steps:[{action:'focus',selector:'#first .active'}]}]};
    const run = () => audit(root,{relationships:true,routes:[route],viewport:{width:520,height:280}});
    const before = await run();
    const candidates = reviewQueue(undefined,before).queue.filter(f => f.rule.startsWith('peer-'));
    assert.deepEqual(candidates.map(f => f.scope.state),['focused','focused']);
    html = markup.replace('<body>','<body class="repaired">');
    const after = await run();
    for (const candidate of candidates) {
      const state = after.relationships.find(sample => sample.state===candidate.scope.state);
      const observation = state.observations.find(item => item.rule===candidate.rule);
      assert.deepEqual(observation.selectors,candidate.selectors);
      assert.equal(observation.passes,true);
      assert.ok(!state.findings.some(item => item.rule===candidate.rule));
    }
  });

test('shared resize purpose follows the painted part across hosts, axes and motion preferences', {skip:!available}, async t => {
  const {measureInteractionTreatments} = await import('../lib/interaction-treatments.mjs');
  const browser = await playwright(process.cwd()).chromium.launch({
    executablePath:process.env.CHROMIUM_EXECUTABLE || undefined
  });
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<style>
    [role=separator]{position:relative}
    #rail{width:12px;height:80px} #split{width:80px;height:24px}
    #rail::before,#split::after{content:'';position:absolute;background:royalblue;opacity:.5;transition:opacity 60ms ease-in}
    #rail::before{inset:0 auto 0 50%;width:2px}
    #split::after{inset:50% 0 auto;height:2px}
    #rail:hover::before,#split:hover::after{opacity:1}
    .drift #split::after{height:3px;opacity:.2;transition:opacity 90ms linear 5ms}
    .drift #split:hover::after{opacity:.6}
    @media(prefers-reduced-motion:reduce){#rail::before,#split::after{transition:none!important}}
  </style><main><div id="rail" role="separator" tabindex="0"></div></main>
  <aside><div id="split" role="separator" tabindex="0"></div></aside><hr role="separator"> `);
  await page.mouse.move(400,300);
  const html = await page.content();
  const run = () => measureInteractionTreatments(page);
  const shared = await run();
  assert.deepEqual(shared.gaps,[]);
  assert.deepEqual(shared.observations.map(o => o.passes),[true]);
  const {sides} = shared.observations[0].measurements;
  assert.deepEqual(sides.map(s => s.hitWidth),[12,24]);
  assert.deepEqual(sides.map(s => s.hover.primitive),['div::before','div::after']);
  assert.ok(sides.every(s => s.paintedChange.contrast > 1 && s.enter[0].easing === 'ease-in'));
  assert.equal(await page.content(),html);
  assert.equal(await page.locator('[role=separator]:hover').count(),0);
  await page.locator('body').evaluate(el => el.classList.add('drift'));
  const [finding] = (await run()).findings;
  assert.deepEqual(finding.measurements.differences,['idleWidth','hoverWidth','idleColor','hoverColor','enter','leave','paintedChange','changedWidth']);
  await page.emulateMedia({reducedMotion:'reduce'});
  const [reduced] = (await run()).findings;
  assert.equal(reduced.measurements.media.reducedMotion,true);
  assert.deepEqual(reduced.measurements.sides.map(s => s.enter),[[],[]]);
  await page.locator('#rail').focus();
  assert.equal((await run()).gaps.length,1);
  await page.setContent(`<style>
    main {position:relative;width:100px;height:80px;border-right:2px solid gray}
    #rail {position:absolute;right:-7px;top:0;width:12px;height:80px}
    #split {position:relative;width:80px;height:24px}
    #split::before {content:'';position:absolute;top:50%;width:100%;height:2px;background:gray}
    #rail::after,#split::after {content:'';position:absolute;background:royalblue;opacity:0}
    #rail::after {left:4px;width:4px;height:100%} #split::after {top:11px;width:100%;height:4px}
    :is(#rail,#split):hover::after {opacity:.5}
  </style><main><div id="rail" data-holz-purpose="resize" data-holz-part="line"></div></main>
  <aside data-holz-purpose="resize"><div id="split" data-holz-part="line"></div></aside>`);
  const baseline = await run();
  assert.deepEqual(baseline.gaps,[]);
  assert.deepEqual(baseline.observations.map(o => o.passes),[true]);
  assert.deepEqual(baseline.observations[0].measurements.sides.map(s => s.idleStroke.width),[2,2]);
  await page.locator('main').evaluate(el => el.style.borderRightWidth='3px');
  assert.deepEqual((await run()).findings[0].measurements.differences,['idleWidth']);
});
