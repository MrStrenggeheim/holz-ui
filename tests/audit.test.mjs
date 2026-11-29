import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { access, mkdtemp, writeFile, readFile, rm, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { audit } from '../lib/audit.mjs';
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
