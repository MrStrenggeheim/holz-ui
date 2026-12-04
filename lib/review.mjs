import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, open, readFile, realpath, stat } from 'node:fs/promises';
import { relative, resolve, sep, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { appendFileSync, closeSync, constants, existsSync, fstatSync, linkSync, openSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { init, list, put } from './store.mjs';
import { installAgent } from './install.mjs';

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

async function directionCapture(root, variant, imagePath, fixture) {
  const [type, data] = await screenshot(root, imagePath).catch(() => { throw fail(409, 'Direction capture is unavailable. Run the concept comparison again.'); });
  if (type !== 'image/png' || digest(data) !== variant.id) throw fail(409, 'Direction capture changed. Run the concept comparison again.');
  const image = '.holz/references/' + variant.id + '.png';
  const reference = { type: 'reference', id: 'direction-' + hash([fixture,variant.id]), title: variant.label, fixture, viewport:variant.viewport, hash: variant.id, image };
  return { reference, data };
}

function preserveDirection(directory, {reference, data}) {
  const target = resolve(directory, reference.hash + '.png');
  const tmp = resolve(directory, '.' + randomBytes(16).toString('hex'));
  writeFileSync(tmp, data, { flag: 'wx', mode: 0o600 });
  try {
    try { linkSync(tmp, target); }
    catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size !== data.length || digest(readFileSync(fd)) !== reference.hash)
          throw fail(409, 'The existing reference differs from the approved capture.');
      } finally { closeSync(fd); }
    }
  } finally { unlinkSync(tmp); }
}

function ignoreCaches(root) {
  const path = resolve(root, '.holz/.gitignore');
  let current = '';
  try { current = readFileSync(path, {encoding:'utf8', flag:constants.O_RDONLY | constants.O_NOFOLLOW}); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const missing = ['cache/', 'index.sqlite*'].filter(line => !current.split(/\r?\n/).includes(line));
  if (missing.length) appendFileSync(path, (current && !current.endsWith('\n') ? '\n' : '') + missing.join('\n') + '\n',
    {flag: constants.O_WRONLY | constants.O_CREAT | constants.O_APPEND | constants.O_NOFOLLOW});
}

export async function serve(root, auditResult, options = {}) {
  root = await realpath(root);
  const legacy = options.projectRoot === undefined && options.targetRoot === undefined;
  let projectRoot = legacy ? root : options.projectRoot ? await realpath(options.projectRoot) : null;
  const targetRoot = await realpath(options.targetRoot ?? projectRoot ?? root);
  const defaultLifetime = legacy ? 'project' : 'once';
  const sessionRecords = new Map();
  const sessionImages = new Map();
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
    if (!projectRoot && existsSync(resolve(targetRoot, 'holz.config.json'))) projectRoot = targetRoot;
    const entries = new Map();
    for (const source of new Set([root, projectRoot].filter(Boolean))) {
      for (const r of list(source)) entries.set(r.id, {r, source});
    }
    for (const r of sessionRecords.values()) entries.set(r.id, {r:structuredClone(r), source:null});
    const records = [];
    references.clear();
    for (const {r, source} of entries.values()) {
      if (!['decision','reference','concept'].includes(r.type)) continue;
      records.push(r);
      delete r.thumbnail;
      const path = r.image ?? r.path ?? r.file;
      if (r.type === 'reference' && typeof path === 'string' && /^\.holz\/references\/[a-zA-Z0-9][a-zA-Z0-9_.-]*\.png$/.test(path)) {
        r.thumbnail = '/references/' + hash([source,path]);
        references.set(r.thumbnail, {source, path});
      }
    }
    return { groups, records, reasons, token, defaultLifetime, projectExists: Boolean(projectRoot),
      projectPath: projectRoot ?? targetRoot, canRemember: typeof options.remember === 'function', revision: hash([auditHash, Boolean(projectRoot), records]) };
  }
  let pending = Promise.resolve();
  async function decide(input) {
    const { record, variant } = prepare(input);
    const lifetime = input.lifetime === undefined ? defaultLifetime : input.lifetime;
    if (!['once','user','project'].includes(lifetime)) throw fail(400, 'Choose a decision lifetime.');
    if (lifetime === 'user' && (!options.remember || record.action !== 'adopt')) throw fail(400, 'Choose an adopted treatment to save a user preference.');
    if (lifetime === 'project' && !projectRoot && input.initIfMissing !== true) throw fail(400, 'Confirm project initialization first.');
    record.lifetime = lifetime;
    if (lifetime === 'project' && projectRoot && projectRoot !== targetRoot) {
      for (const usage of [...record.scope, ...record.exceptions]) {
        if (usage.file) usage.file = relative(projectRoot, resolve(targetRoot, usage.file));
      }
    }
    let capture;
    if (record.scopeMode === 'concept' && record.action === 'adopt') {
      capture = await directionCapture(root, variant, images[variant.usages[0].image?.slice(8)], record.scope[0].file);
      record.links = [capture.reference.id];
    }
    if (lifetime === 'project') {
      const destination = projectRoot ?? targetRoot;
      const cache = await localDir(destination, ['.holz', 'cache']);
      await localDir(destination, ['.holz', 'records']);
      const directory = capture && await localDir(destination, ['.holz', 'references']);
      const lock = new DatabaseSync(resolve(cache, 'review-lock.sqlite'));
      try {
        lock.exec('PRAGMA busy_timeout=1500; BEGIN IMMEDIATE');
        if (state().revision !== input.revision) throw fail(409, 'The review changed. Reload and check the impact again.');
        if (!projectRoot) {
          init(destination);
          installAgent(destination);
        }
        if (!legacy) ignoreCaches(destination);
        if (capture) {
          preserveDirection(directory, capture);
          put(destination, capture.reference);
        }
        put(destination, record);
        projectRoot = destination;
      } finally { lock.close(); }
    } else {
      if (lifetime === 'user') {
        const {id, role, styles, groupId, variantId, why} = record;
        const portableStyles = Object.fromEntries(Object.entries(styles ?? {}).filter(([,value]) =>
          typeof value === 'string' && !/url\s*\(|image-set\s*\(/i.test(value)));
        const title = capture ? groupId + ' · ' + variant.label.replace(/\.html?$/i, '').replace(/[-_]+/g, ' ') : role;
        await options.remember({id, type:'decision', action:'adopt', title, role, styles:portableStyles, groupId, variantId, why});
      }
      if (capture) {
        sessionImages.set(capture.reference.image, capture.data);
        sessionRecords.set(capture.reference.id, capture.reference);
      }
      sessionRecords.set(record.id, record);
    }
    await options.onDecision?.(JSON.parse(JSON.stringify(record)), lifetime);
    return record;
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
    if(scopeMode==='concept' && variant.viewport) record.viewport=variant.viewport;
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
          const entry = references.get(path);
          const [type, data] = entry.source ? await screenshot(entry.source, entry.path, true).catch(() => { throw fail(404, 'Image unavailable.'); })
            : ['image/png', sessionImages.get(entry.path)];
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
        const decision = pending.then(() => decide(input));
        pending = decision.catch(() => {});
        return send(201, 'application/json', JSON.stringify(await decision));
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
