import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { access, readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { evidenceDirectory } from '../adapters/evidence.mjs';
import { config } from './store.mjs';
import { sourceFiles, inside } from './files.mjs';
import { parseSource, describe, identity } from '../adapters/source.mjs';
import { playwright, rendered, properties } from '../adapters/playwright.mjs';
import { relationshipAudit } from '../adapters/relationship-audit.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const id = (...parts) => hash(JSON.stringify(parts)).slice(0, 24);

async function cached(targetRoot, storageRoot, cachePath, key) {
  try {
    const entry = JSON.parse(await readFile(cachePath, 'utf8'));
    if (entry.key !== key) return;
    for (const [asset, digest] of entry.result.dependencies) {
      const full = inside(targetRoot, asset);
      if (await realpath(full) !== full || hash(await readFile(full)) !== digest) return;
    }
    for (const { usage } of entry.result.rows) {
      if (usage.image) await access(inside(storageRoot, usage.image));
    }
    return entry.result;
  } catch (e) {
    if (e.code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
  }
}

function groupRows(rows, includeUniform) {
  const groups = new Map();
  for (const row of rows) {
    const { role, styles, usage, evidence } = row;
    if (!groups.has(role)) groups.set(role, new Map());
    const variants = groups.get(role);
    const key = id(role, evidence, evidence === 'computed' ? styles : row.signature);
    if (!variants.has(key)) {
      const variant = { id: key, label: row.variantLabel, styles, evidence, usages: [] };
      if (evidence === 'source') {
        const [classes, inlineStyle, data] = row.signature;
        variant.source = { classes, inlineStyle, data: Object.fromEntries(data) };
      }
      variants.set(key, variant);
    }
    variants.get(key).usages.push(usage);
  }
  return [...groups].filter(([, variants]) => includeUniform || variants.size > 1)
    .map(([role, variants]) => ({ id: id(role), role, variants: [...variants.values()] }));
}

export async function audit(targetRoot, { storageRoot = targetRoot, ...options } = {}) {
  targetRoot = await realpath(targetRoot);
  storageRoot = path.resolve(storageRoot);
  const cfg = config(targetRoot);
  const settings = { mode: 'auto', cache: true, screenshots: false, properties,
    viewport: { width: 1280, height: 800 }, timeout: 15000, routes: cfg.routes || [], baseURL: cfg.baseURL,
    ...cfg.audit, ...options };
  if (options.sourceOnly) {
    settings.mode = 'source';
    settings.routes = [];
    settings.screenshots = false;
    settings.cache = options.cache ?? false;
  } else if (settings.render === true) settings.mode = 'computed';
  if (!['auto', 'computed', 'source'].includes(settings.mode)) throw new Error('Unknown audit mode');
  if (!Array.isArray(settings.properties) || !settings.properties.length ||
      !settings.properties.every(p => typeof p === 'string' && p.trim())) throw new Error('Expected CSS property names');
  settings.properties = [...new Set(settings.properties)].sort();
  const routes = settings.routes.map(value => {
    const route = typeof value === 'string' ? { url: value } : value;
    const url = new URL(route.url ?? route.path, settings.baseURL);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Expected HTTP route');
    return { ...route, url: url.href };
  });
  const pw = settings.mode !== 'source' && playwright(targetRoot);
  const withRelationships = settings.relationships === true;
  if (!withRelationships && !pw && (routes.length || settings.mode === 'computed' || settings.screenshots))
    throw new Error('Rendered audit requires Playwright and Chromium. See docs/audit.md.');
  const skipStatic = withRelationships && !settings.sourceOnly && (routes.length || settings.baseURL) && !settings.includeStatic;
  const files = skipStatic ? [] : sourceFiles(targetRoot, settings.sources ?? cfg.sources);
  const htmlFiles = files.filter(f => /\.html?$/i.test(f));
  const warnings = new Set();
  const stats = { hits: 0, misses: 0, routes: 0 };
  const rows = [];
  let cssKey = '';
  if (!pw) {
    warnings.add('Source evidence only. Computed styles were not measured.');
  }
  if (!pw && settings.cache) {
    const css = [];
    for (const f of files.filter(f => /\.css$/i.test(f))) css.push([f, hash(await readFile(inside(targetRoot, f)))]);
    cssKey = id(css);
  }
  let directory;
  async function cacheDirectory() {
    directory ??= await evidenceDirectory(storageRoot, 'audit');
    return directory;
  }
  async function saveImage(bytes) {
    const name = path.join(await cacheDirectory(), hash(bytes) + '.png');
    try { await writeFile(name, bytes, { flag: 'wx' }); }
    catch (e) { if (e.code !== 'EEXIST') throw e; }
    return path.join('.holz', 'cache', 'audit', path.basename(name));
  }
  let browser;
  async function sample(args) {
    browser ??= pw.chromium.launch({ executablePath: process.env.CHROMIUM_EXECUTABLE || undefined });
    return rendered(await browser, { targetRoot, settings, saveImage, ...args });
  }
  function collect(result) {
    for (const row of result.rows) rows.push(row);
    for (const warning of result.warnings) warnings.add(warning);
  }
  try {
    let report;
    if (withRelationships) {
      report = await relationshipAudit({ targetRoot, settings, routes, htmlFiles, pw, sample, collect, saveImage, stats });
      for (const gap of report.coverage.gaps) warnings.add(gap);
    }
    const inventoryFiles = withRelationships && pw ? [] : htmlFiles;
    for (const file of inventoryFiles) {
      const bytes = await readFile(inside(targetRoot, file));
      const key = id('audit-v3', hash(bytes), cssKey, pw?.version, process.env.CHROMIUM_EXECUTABLE,
        settings.properties, settings.viewport, settings.screenshots);
      const cachePath = settings.cache && path.join(await cacheDirectory(), id(targetRoot, file) + '.json');
      const hit = cachePath && !settings.all && await cached(targetRoot, storageRoot, cachePath, key);
      if (hit) {
        stats.hits++;
        collect(hit);
        continue;
      }
      stats.misses++;
      const source = await parseSource(bytes, { markLines: Boolean(pw) });
      let result;
      if (pw) result = await sample({ file, source });
      else {
        const rows = source.rows.flatMap(row => {
          const desc = describe(row);
          return desc ? [{ ...desc, styles: {}, evidence: 'source',
            usage: { file, label: desc.label, line: row.line, ...identity(row.attrs) } }] : [];
        });
        result = { rows, dependencies: [], warnings: [] };
      }
      if (cachePath && !result.warnings.length) {
        const tmp = cachePath + '.' + randomUUID();
        await writeFile(tmp, JSON.stringify({ key, result }), { flag: 'wx' });
        await rename(tmp, cachePath);
      }
      collect(result);
    }
    for (const route of withRelationships ? [] : routes) {
      collect(await sample({ route }));
      stats.routes++;
    }
    return { groups: groupRows(rows, settings.includeUniform === true), mode: pw ? 'computed' : 'source',
      cache: stats, warnings: [...warnings], ...report };
  } finally { await (await browser?.catch(() => undefined))?.close(); }
}
