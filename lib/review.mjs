import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { link, mkdir, open, readFile, realpath, stat, unlink, writeFile } from 'node:fs/promises';
import { resolve, sep, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { constants } from 'node:fs';
import { list, put } from './store.mjs';

const assets = new Map([
  ['/wordmark.svg', ['../brand/wordmark.svg', 'image/svg+xml']],
  ['/', ['index.html', 'text/html']],
  ['/review.js', ['review.js', 'text/javascript']],
  ['/review.css', ['review.css', 'text/css']],
]);
const reasons = ['Consistency', 'Readability', 'Brand fit', 'Context'];
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });

async function body(req) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 16384) throw fail(413, 'Request too large.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()); }
  catch { throw fail(400, 'Invalid JSON.'); }
}

async function screenshot(root, name, reference = false) {
  const cache = resolve(root, reference ? '.holz/references' : '.holz/cache');
  const path = isAbsolute(name) || name.startsWith('.holz/') ? resolve(root, name) : resolve(cache, name);
  // Check the opened descriptor so symlink swaps cannot redirect a subsequent read.
  if (!path.startsWith(cache + sep) || await realpath(cache) !== cache) throw fail(404, 'Image unavailable.');
  const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const target = await realpath('/proc/self/fd/' + handle.fd).catch(async () => {
      const actual = await realpath(path);
      const a = await stat(actual), b = await handle.stat();
      if (a.dev !== b.dev || a.ino !== b.ino) throw fail(404, 'Image unavailable.');
      return actual;
    });
    const info = await handle.stat();
    if (!target.startsWith(cache + sep) || !info.isFile() || info.size > 24 * 1024 * 1024) throw fail(404, 'Image unavailable.');
    const data = await handle.readFile();
    let type;
    if (data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') type = 'image/png';
    if (data.subarray(0, 3).toString('hex') === 'ffd8ff') type = 'image/jpeg';
    if (data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP') type = 'image/webp';
    if (!type || (reference && type !== 'image/png')) throw fail(404, 'Image unavailable.');
    return [type, data];
  } finally { await handle.close(); }
}

async function localDir(root, parts) {
  let path = root;
  for (const part of parts) {
    path = resolve(path, part);
    await mkdir(path, { recursive: true });
    if (await realpath(path) !== path) throw fail(400, 'Expected a project-local directory.');
  }
  return path;
}

async function preserveDirection(root, variant, imagePath) {
  const [type, data] = await screenshot(root, imagePath).catch(() => { throw fail(409, 'Direction capture is unavailable. Run the concept comparison again.'); });
  if (type !== 'image/png' || digest(data) !== variant.id) throw fail(409, 'Direction capture changed. Run the concept comparison again.');
  const directory = await localDir(root, ['.holz', 'references']);
  const image = '.holz/references/' + variant.id + '.png';
  const tmp = resolve(directory, '.' + randomBytes(16).toString('hex'));
  await writeFile(tmp, data, { flag: 'wx', mode: 0o600 });
  try {
    try { await link(tmp, resolve(root, image)); }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const [, existing] = await screenshot(root, image, true);
      if (digest(existing) !== variant.id) throw fail(409, 'The existing reference differs from the approved capture.');
    }
  } finally { await unlink(tmp); }
  const fixture = variant.usages[0].file;
  return { type: 'reference', id: 'direction-' + hash([fixture,variant.id]), title: variant.label, fixture, hash: variant.id, image };
}

export async function serve(root, auditResult, options = {}) {
  root = await realpath(root);
  const port = options.port ?? 0;
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new RangeError('Invalid review port');
  const groups = structuredClone(auditResult.groups);
  const images = [];
  for (const group of groups) {
    if (group.role === 'Design direction' && group.variants.every(v => /^[0-9a-f]{64}$/.test(v.id))) group.kind ??= 'concept';
    let index = 0;
    for (const variant of group.variants) {
      for (const usage of variant.usages) {
        usage.index = index++;
        if (typeof usage.image === 'string') usage.image = '/images/' + (images.push(usage.image) - 1);
        else delete usage.image;
      }
    }
  }
  const auditHash = hash(auditResult.groups);
  const token = randomBytes(32).toString('hex');
  let url;
  const references = new Map();
  function state() {
    const records = list(root).filter(r => ['decision','reference','concept'].includes(r.type));
    for (const r of records) {
      delete r.thumbnail;
      const path = r.image ?? r.path ?? r.file;
      if (r.type === 'reference' && typeof path === 'string' && /^\.holz\/references\/[a-zA-Z0-9][a-zA-Z0-9_.-]*\.png$/.test(path)) {
        r.thumbnail = '/references/' + hash(path);
        references.set(r.thumbnail, path);
      }
    }
    return { groups, records, reasons, token, revision: hash([auditHash, records]) };
  }
  function prepare(input) {
    const { revision } = state();
    if (input?.revision !== revision) throw fail(409, 'The review changed. Reload and check the impact again.');
    const group = groups.find(g => g.id === input.groupId);
    const variant = group?.variants.find(v => v.id === input.variantId);
    const usages = group?.variants.flatMap(v => v.usages) ?? [];
    const scopeMode = input.scopeMode ?? 'selected';
    const why = input.why ?? [];
    if (!['selected', 'project', 'concept'].includes(scopeMode) || (group?.kind === 'concept') !== (scopeMode === 'concept') || !variant || !['adopt', 'exception', 'defer'].includes(input.action) ||
        !Array.isArray(input.scope) || input.scope.length === 0 || new Set(input.scope).size !== input.scope.length ||
        !input.scope.every(i => Number.isInteger(i) && i >= 0 && i < usages.length) ||
        !Array.isArray(why) || !why.every(r => reasons.includes(r))) {
      throw fail(400, 'Choose a variant, valid scope and action.');
    }
    function location({ file, line, label, selector, key, usageKey, id }) {
      return { file, line, label, selector, key, usageKey, id };
    }
    const record = {
      type: 'decision', id: 'review-' + hash([group.id, revision]).slice(0, 28),
      title: group.role + ' · ' + variant.label, groupId: group.id, role: group.role,
      variantId: variant.id, styles: variant.styles, action: input.action, why: [...new Set(input.why ?? [])],
      scopeMode, includesFuture: scopeMode === 'project',
      exceptions: scopeMode === 'project' ? usages.filter(u => !input.scope.includes(u.index)).map(location) : [],
      scope: [...input.scope].sort((a,b) => a-b).map(i => location(usages[i])), createdAt: new Date().toISOString(),
    };
    if (scopeMode === 'concept' && (input.scope.length !== 1 || usages[input.scope[0]] !== variant.usages[0])) throw fail(400, 'Choose one direction.');
    return { record, variant };
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
    function send(status, type, data) {
      res.writeHead(status, { 'Content-Type': type });
      res.end(data);
    }
    try {
      if (req.headers.host !== url?.slice(7) || (req.headers.origin && req.headers.origin !== url) ||
          req.headers['sec-fetch-site'] === 'cross-site') throw fail(403, 'Local review only.');
      const path = req.url;
      if (req.method === 'GET') {
        if (references.has(path)) {
          const [type, data] = await screenshot(root, references.get(path), true).catch(() => { throw fail(404, 'Image unavailable.'); });
          return send(200, type, data);
        }
        if (path === '/api/state') return send(200, 'application/json', JSON.stringify(await state()));
        if (assets.has(path)) {
          const [file, type] = assets.get(path);
          return send(200, type + '; charset=utf-8', await readFile(new URL('../review/' + file, import.meta.url)));
        }
        const image = /^\/images\/(0|[1-9]\d*)$/.exec(path);
        if (image && images[image[1]]) {
          const [type, data] = await screenshot(root, images[image[1]]).catch(() => { throw fail(404, 'Image unavailable.'); });
          return send(200, type, data);
        }
      }
      if (req.method === 'POST' && path === '/api/decisions') {
        if (req.headers.origin !== url || req.headers['x-review-token'] !== token) throw fail(403, 'Invalid review session.');
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') throw fail(415, 'Expected JSON.');
        const input = await body(req);
        const { record, variant } = prepare(input);
        let reference;
        if (record.scopeMode === 'concept' && record.action === 'adopt') {
          reference = await preserveDirection(root, variant, images[variant.usages[0].image?.slice(8)]);
          record.links = [reference.id];
        }
        const cache = await localDir(root, ['.holz', 'cache']);
        await localDir(root, ['.holz', 'records']);
        // SQLite releases this process-wide writer lock even after a crash.
        const lock = new DatabaseSync(resolve(cache, 'review-lock.sqlite'));
        try {
          lock.exec('PRAGMA busy_timeout=1500; BEGIN IMMEDIATE');
          if (state().revision !== input.revision) throw fail(409, 'The review changed. Reload and check the impact again.');
          if (reference) put(root, reference);
          put(root, record);
          return send(201, 'application/json', JSON.stringify(record));
        } finally { lock.close(); }
      }
      throw fail(404, 'Unknown review route.');
    } catch (error) {
      send(error.status ?? 500, 'application/json', JSON.stringify({ error: error.status ? error.message : 'Could not access the review store.' }));
    }
  });
  await new Promise((ok, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => {
      url = 'http://127.0.0.1:' + server.address().port;
      server.off('error', reject);
      ok();
    });
  });
  return { server, url: options.gallery ? url + '/#gallery' : url };
}
