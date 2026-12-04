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
  assert.deepEqual(first.findings.map(f => f.rule).sort(), rules, JSON.stringify(first));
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
  assert.deepEqual(repaired.findings, []);
  assert.deepEqual(repaired.observations.map(o => o.rule).sort(), rules);
  for (const observation of repaired.observations) {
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
