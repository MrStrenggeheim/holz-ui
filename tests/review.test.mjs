import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { serve } from '../lib/review.mjs';
import { list, put } from '../lib/store.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const audit = { groups: [{ id: 'save', role: 'Save button', variants: ['Brick', 'Ink'].map((label, i) => ({
  id: label.toLowerCase(), label, styles: { 'background-color': i ? 'black' : 'brown', color: 'white' },
  usages: [{ file: 'editor.html', label: 'Save ' + label, line: i + 4, selector: '#save' + i, key: 'k' + i, image: '.holz/cache/save.png' }],
})) }] };

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'holz-review-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, '.holz/cache'), {recursive: true});
  await writeFile(join(root, '.holz/cache/save.png'), png);
  return root;
}
async function start(t, root, data = audit, opts) {
  const { server, url } = await serve(root, data, opts);
  t.after(() => new Promise(done => { server.close(done); server.closeAllConnections(); }));
  const origin = new URL(url).origin;
  const state = () => fetch(origin + '/api/state').then(r => r.json());
  async function post(s, fields = {}, headers = {}) {
    return fetch(origin + '/api/decisions', { method: 'POST', headers: {
      origin, 'content-type': 'application/json', 'x-review-token': s.token, ...headers,
    }, body: JSON.stringify({ revision: s.revision, groupId:'save', variantId:'ink', action:'adopt', scope:[0], ...fields }) });
  }
  return { server, url, state, post };
}
test('parallel reviewers, stale writes, origin and input checks', async t => {
  const root = await fixture(t);
  const a = await start(t,root), b = await start(t,root);
  const x = await a.state(), y = await b.state();
  assert.equal(a.server.address().address, '127.0.0.1');
  assert.equal((await a.post(x,{}, {origin:'https://elsewhere.invalid'})).status,403);
  assert.equal((await a.post(x,{}, {'x-review-token':'bad'})).status,403);
  assert.equal((await a.post(x,{scope:[9]})).status,400);
  assert.equal((await a.post(x,{scope:[0,0]})).status,400);
  const fields = { scopeMode:'project', why:['Consistency'] };
  const writes = await Promise.all([a.post(x,fields),b.post(y,fields)]);
  assert.deepEqual(writes.map(r => r.status).sort(),[201,409]);
  const [d] = list(root);
  assert.equal(d.scope[0].key,'k0');
  assert.equal(d.exceptions[0].selector,'#save1');
  assert.equal(d.includesFuture,true);
  assert.deepEqual(d.styles,audit.groups[0].variants[1].styles);
  assert.equal((await a.post(x)).status,409);
  for (const action of ['exception','defer']) assert.equal((await a.post(await a.state(),{action})).status,201);
});
test('images are limited to review evidence and local reference PNGs', async t => {
  const root = await fixture(t);
  await mkdir(join(root,'.holz/references'));
  await writeFile(join(root,'outside.png'),png);
  await symlink(join(root,'outside.png'),join(root,'.holz/references/link.png'));
  await writeFile(join(root,'.holz/references/ok.png'),png);
  for (const [id,image] of [['link','.holz/references/link.png'],['ok','.holz/references/ok.png'],['invalid','.holz/references/../outside.png']])
    put(root,{id,type:'reference',title:id,image});
  const data = structuredClone(audit);
  data.groups[0].variants[0].usages[0].image = join(root,'outside.png');
  const a = await start(t,root,data,{gallery:true});
  assert.equal(new URL(a.url).hash,'#gallery');
  const state = await a.state();
  for (const r of state.records) {
    if (r.id === 'invalid') assert.equal(r.thumbnail,undefined);
    else assert.equal((await fetch(new URL(r.thumbnail,a.url))).status,r.id === 'ok' ? 200 : 404);
  }
  assert.equal((await fetch(new URL('/images/0',a.url))).status,404);
  assert.equal((await fetch(new URL('/images/1',a.url))).headers.get('content-type'),'image/png');
});
function direction() {
  return {groups:[{id:'board',role:'Design direction',kind:'concept',variants:[{
    id:sha(png),label:'Workbench',styles:{},usages:[{file:'board.html',label:'Workbench',line:1,image:'.holz/cache/save.png'}],
  }]}]};
}
test('concept verifies capture and persists a linked baseline', async t => {
  const root = await fixture(t), a = await start(t,root,direction());
  const fields = { groupId:'board', variantId:sha(png),scopeMode:'concept' };
  const state = await a.state();
  await writeFile(join(root,'.holz/cache/save.png'),Buffer.concat([png,png]));
  assert.equal((await a.post(state,fields)).status,409);
  assert.equal(list(root).length,0);
  await writeFile(join(root,'.holz/cache/save.png'),png);
  assert.equal((await a.post(state,fields)).status,201);
  await rm(join(root,'.holz/cache/save.png'));
  const records = list(root);
  const ref = records.find(r => r.type === 'reference');
  assert.deepEqual(records.find(r => r.type === 'decision').links,[ref.id]);
  assert.equal(ref.fixture,'board.html');
  assert.equal(sha(await readFile(join(root,ref.image))),ref.hash);
  const gallery = await a.state();
  assert.equal((await fetch(new URL(gallery.records.find(r => r.id === ref.id).thumbnail,a.url))).status,200);
});
let driver;

test('once and user decisions stay in the review even with project-local storage', async t => {
  const root = await fixture(t);
  const received = [], remembered = [];
  const a = await start(t,root,audit,{targetRoot:root,projectRoot:root,
    onDecision:(record,lifetime) => received.push({record,lifetime}), remember:r => remembered.push(r)});
  for (const lifetime of ['once','user']) {
    const response = await a.post(await a.state(), {lifetime,scopeMode:'project'});
    assert.equal(response.status,201);
    const record = await response.json();
    assert.deepEqual(received.at(-1),{record,lifetime});
    assert.equal(record.scope[0].file,'editor.html');
    assert.equal(record.exceptions[0].selector,'#save1');
  }
  assert.equal(remembered.length,1);
  assert.equal(remembered[0].variantId,'ink');
  assert.doesNotMatch(JSON.stringify(remembered), /editor\.html|#save|exceptions|scope/);
  assert.equal((await a.state()).records.length,2);
  assert.deepEqual(await readdir(join(root,'.holz')),['cache']);
  assert.deepEqual(await readdir(join(root,'.holz/cache')),['save.png']);
  assert.equal((await a.post(await a.state(),{lifetime:'forever'})).status,400);
  assert.equal((await a.post(await a.state(),{lifetime:'user',action:'defer'})).status,400);
});

test('concept lifetimes verify storage captures and require consent to create a project', async t => {
  const storage = await fixture(t), target = await mkdtemp(join(tmpdir(),'holz-target-'));
  t.after(() => rm(target,{recursive:true,force:true}));
  const remembered = [];
  const a = await start(t,storage,direction(),{targetRoot:target,projectRoot:null,remember:r => remembered.push(r)});
  const fields = {groupId:'board',variantId:sha(png),scopeMode:'concept'};
  const receipt = await a.post(await a.state(),fields);
  assert.equal((await receipt.json()).lifetime,'once');
  for (const initIfMissing of [false,'true']) {
    assert.equal((await a.post(await a.state(),{...fields,lifetime:'project',initIfMissing})).status,400);
  }
  assert.equal((await a.post(await a.state(),{...fields,lifetime:'user'})).status,201);
  assert.doesNotMatch(JSON.stringify(remembered), /board\.html|\.png|fixture|links/);
  assert.deepEqual(await readdir(target),[]);
  const ref = (await a.state()).records.find(r => r.type === 'reference');
  assert.deepEqual(Buffer.from(await (await fetch(new URL(ref.thumbnail,a.url))).arrayBuffer()),png);
  assert.equal((await a.post(await a.state(),{...fields,lifetime:'project',initIfMissing:true})).status,201);
  assert.equal((await a.state()).projectExists,true);
  assert.deepEqual(JSON.parse(await readFile(join(target,'holz.config.json'),'utf8')),{});
  assert.match(await readFile(join(target,'.holz/.gitignore'),'utf8'),/cache\/\nindex\.sqlite\*/);
  assert.deepEqual(list(storage),[]);
  await rm(join(storage,'.holz/cache/save.png'));
  const b = await start(t,storage,{groups:[]},{targetRoot:target,projectRoot:target});
  const gallery = (await b.state()).records;
  const saved = gallery.find(r => r.type === 'reference');
  assert.deepEqual(gallery.find(r => r.type === 'decision').links,[saved.id]);
  assert.deepEqual(Buffer.from(await (await fetch(new URL(saved.thumbnail,b.url))).arrayBuffer()),png);
});
try { driver = createRequire(import.meta.url)(process.env.HOLZ_PLAYWRIGHT || 'playwright'); }
catch (error) { if (process.env.HOLZ_PLAYWRIGHT || error.code !== 'MODULE_NOT_FOUND') throw error; }
test('Playwright operates scoped review, impact, gallery and concept approval', {skip: !driver && 'Playwright is optional'}, async t => {
  const root = await fixture(t);
  const a = await start(t,root,{groups:[...audit.groups,...direction().groups]});
  const browser = await driver.chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1280,height:900}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(a.url);
  await page.getByRole('button',{name:'Preview Ink'}).click();
  assert.equal(await page.locator('.usage .sample span').first().evaluate(n => n.style.backgroundColor),'black');
  await page.getByLabel('Apply to').selectOption('project');
  await page.getByRole('checkbox').last().uncheck();
  await page.getByRole('button',{name:'Context',exact:true}).click();
  await page.getByRole('button',{name:'Review impact'}).focus();
  await page.keyboard.press('Enter');
  assert.match(await page.locator('dialog').innerText(),/Exception · Save Ink/);
  await page.keyboard.press('Escape');
  assert.equal(list(root).length,0);
  for (const width of [768,320]) {
    await page.setViewportSize({width,height:800});
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.getByRole('button',{name:'Review impact'}).click();
  await page.getByRole('button',{name:'Confirm decision'}).click();
  await page.getByRole('heading',{name:'Past decisions'}).waitFor();
  assert.deepEqual(list(root)[0].why,['Context']);
  await page.getByRole('link',{name:'Review'}).click();
  await page.getByLabel('Review group').selectOption('board');
  await page.getByRole('heading',{name:'Compare directions'}).waitFor();
  await page.locator('.card img').evaluate(i => i.decode());
  await page.getByRole('button',{name:'Review impact'}).click();
  await page.getByRole('button',{name:'Confirm decision'}).click();
  await page.getByRole('heading',{name:'Past decisions'}).waitFor();
  await page.locator('.card img').evaluate(i => i.decode());
  assert.deepEqual(errors,[]);
});

test('browser requires fresh initialization consent for a project direction', {skip:!driver}, async t => {
  const storage = await fixture(t), target = await mkdtemp(join(tmpdir(),'holz-ui-target-'));
  t.after(() => rm(target,{recursive:true,force:true}));
  const a = await start(t,storage,direction(),{projectRoot:null,targetRoot:target});
  const browser = await driver.chromium.launch({executablePath:process.env.CHROMIUM_EXECUTABLE || undefined});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:320,height:800}});
  await page.goto(a.url);
  const review = page.getByRole('button',{name:'Review impact'});
  await review.click();
  const lifetime = page.getByLabel('Save decision for'), consent = page.getByLabel('Initialize Holz in');
  const confirm = page.getByRole('button',{name:'Confirm decision'});
  assert.equal(await lifetime.inputValue(),'once');
  await lifetime.selectOption('project');
  assert(await confirm.isDisabled());
  await consent.check();
  await page.keyboard.press('Escape');
  assert.deepEqual(await readdir(target),[]);
  await review.click();
  await lifetime.selectOption('project');
  assert(await confirm.isDisabled());
  await consent.check();
  await confirm.click();
  await page.getByRole('heading',{name:'Past decisions'}).waitFor();
  await page.locator('.card img').evaluate(i => i.decode());
  assert.equal(list(target).filter(r => r.type === 'decision').length,1);
});
