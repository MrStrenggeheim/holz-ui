import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { put } from '../lib/store.mjs';
import { approve } from '../lib/snapshot.mjs';
import { referenceGallery } from '../lib/reference-gallery.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const sha = data => createHash('sha256').update(data).digest('hex');
async function project(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'holz-reference-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, '.holz/cache/snapshots'), { recursive: true });
  return root;
}
const record = (root, id, fields = {}) => put(root, { type: 'reference', id, title: id, ...fields });
const shot = (root, id) => path.join(root, '.holz/cache/snapshots', id + '.png');
const html = async root => readFile(await referenceGallery(root), 'utf8');

test('builds a portable report from current bytes and refreshes the approval lifecycle', async t => {
  const root = await project(t);
  const file = path.join(root, '.holz/cache/reference-gallery.html');
  assert.equal(await referenceGallery(root), file);
  assert.match(await readFile(file, 'utf8'), /No reference records/);
  record(root, 'dialog', { state: 'Open', theme: 'dark', context: 'Checkout', title: '<script>unsafe()</script>' });
  put(root, { id: 'other', type: 'concept', title: 'Secret unrelated record' });
  await writeFile(shot(root, 'dialog'), png);
  const report = await html(root);
  assert.match(report, /Awaiting approval/);
  assert.ok(report.includes('holz approve dialog ' + sha(png)));
  assert.ok(report.includes(png.toString('base64')));
  assert.ok(report.includes('&lt;script&gt;unsafe()&lt;/script&gt;'));
  assert.doesNotMatch(report, /Secret unrelated record|<script>unsafe/);
  approve(root, 'dialog', sha(png));
  const approved = await html(root);
  assert.match(approved, /data-status="Matches approved"/);
  assert.match(approved, /aria-pressed="false">Overlay/);
  await rm(shot(root, 'dialog'));
  const missing = await html(root);
  assert.match(missing, /data-status="Awaiting snapshot"/);
  assert.doesNotMatch(missing, /holz approve dialog/);
});

test('rejects unverified, truncated and symlinked evidence while preserving other cards', async t => {
  const root = await project(t);
  record(root, 'broken');
  record(root, 'linked');
  record(root, 'bad-baseline', { image: '.holz/references/base.png', hash: 'a'.repeat(64) });
  await mkdir(path.join(root, '.holz/references'));
  await writeFile(path.join(root, '.holz/references/base.png'), png);
  await writeFile(shot(root, 'broken'), png.subarray(0, -5));
  await symlink(path.join(root, '.holz/references/base.png'), shot(root, 'linked'));
  const result = await html(root);
  assert.equal(result.match(/data-status="Evidence issue"/g).length, 3);
  assert.match(result, /Approved SHA-256 differs/);
  assert.match(result, /symbolic link/);
  assert.doesNotMatch(result, /data:image\/png;base64|holz approve /);
});

const require = createRequire(import.meta.url);
let driver;
try { driver = require(process.env.HOLZ_PLAYWRIGHT || 'playwright'); }
catch (error) { if (process.env.HOLZ_PLAYWRIGHT || error.code !== 'MODULE_NOT_FOUND') throw error; }

test('offline dashboard filters and overlays changed captures at narrow and wide widths', {skip: !driver}, async t => {
  const root = await project(t);
  const browser = await driver.chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: {width: 840, height: 500} });
  record(root, 'editor', { title: 'Editor at rest', theme: 'dark', state: 'Ready', fixture: 'editor.html' });
  record(root, 'search', { theme: 'light', state: 'Open' });
  await page.setContent('<main style="padding:30px"><h1>Editor</h1><button>Save draft</button></main>');
  const before = await page.screenshot({ path: shot(root, 'editor') });
  approve(root, 'editor', sha(before));
  await page.locator('button').evaluate(el => el.style.backgroundColor = 'tomato');
  const after = await page.screenshot({ path: shot(root, 'editor') });
  const file = await referenceGallery(root);
  const requests = [];
  page.on('request', req => { if (/^https?:/.test(req.url())) requests.push(req.url()); });
  await page.goto(pathToFileURL(file).href);
  const card = page.locator('article[data-status="Changed"]');
  assert.equal(await card.count(), 1);
  assert.equal(await card.locator('.command code').textContent(), 'holz approve editor ' + sha(after));
  assert.deepEqual(await card.locator('img').evaluateAll(imgs => imgs.map(img => img.naturalWidth)), [840,840]);
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.getByRole('button', { name: 'Overlay' }).focus();
  await page.keyboard.press('Enter');
  const range = page.getByRole('slider');
  await range.focus();
  await page.keyboard.press('End');
  assert.equal(await card.locator('output').textContent(), '100%');
  await page.getByRole('button', { name: 'Overlay' }).click();
  assert.equal(await range.isVisible(), false);
  await page.getByLabel('Theme', {exact:true}).selectOption('dark');
  await page.getByLabel('State', {exact:true}).selectOption('Ready');
  await page.getByLabel('Status', {exact:true}).selectOption('Changed');
  assert.equal(await page.locator('article:visible').count(), 1);
  await page.getByLabel('Search references').fill('no match');
  assert.equal(await page.locator('#empty').isVisible(), true);
  await page.getByLabel('Search references').fill('editor.html');
  assert.equal(await card.isVisible(), true);
  assert.deepEqual(requests, []);
});
