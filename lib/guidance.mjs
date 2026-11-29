import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash, randomUUID} from 'node:crypto';
import {isDeepStrictEqual} from 'node:util';
import {context, get, list, validate} from './store.mjs';

const read = file => fs.readFileSync(file, 'utf8');
const rules = JSON.parse(read(new URL('../data/rules.json', import.meta.url)));
const refs = new URL('../integration/skills/holz-ui/references/', import.meta.url);
const methods = fs.readdirSync(refs).filter(name => name.endsWith('.md')).sort().map(name => {
  const content = read(new URL(name, refs));
  const [heading, body] = content.split('\n\n');
  return {id: 'method-' + name.slice(0, -3), type:'method', title:heading.slice(2),
    scope:'Design method', module:'references/' + name, body, content,
    source:content.match(/\]\((https:\/\/[^)]+)\)/)?.[1]};
});

function preferenceDir() {
  const base = process.env.XDG_CONFIG_HOME;
  return path.join(base && path.isAbsolute(base) ? base : path.join(os.homedir(), '.config'), 'holz-ui', 'preferences');
}

export function bundledGuidance() {
  return structuredClone([...rules, ...methods]);
}

// User guidelines retain treatment and rationale. Usage locations, project IDs,
// selectors, assets and snapshots belong to the originating project.
function portable(record) {
  validate(record);
  const legacy = record.type === 'guideline';
  if (!legacy && (record.type !== 'decision' || record.action !== 'adopt'))
    throw new TypeError('Expected an adopted decision or a preference guideline');
  let id = legacy ? record.id : 'pref-' + record.id;
  if (id.length > 128) id = 'pref-' + createHash('sha256').update(record.id).digest('hex');
  const hasLocation = value => typeof value !== 'string' || /(?:url\s*\(|(?:^|[\s("'=])(?:[.~]?[\\/]|[\w.-]+[\\/])[\w.-]+|\b[\w.-]+\.(?:html?|css|jsx?|tsx?|vue|svelte|png|svg)\b)/i.test(value);
  const role = record.role && !hasLocation(record.role) ? record.role : undefined;
  const result = {id, type: 'guideline', title: hasLocation(record.title) ? role || 'Preferred treatment' : record.title};
  if (role) result.role = role;
  for (const key of ['groupId','variantId']) {
    if (typeof record[key] === 'string' && /^[\w-]{1,128}$/.test(record[key])) result[key] = record[key];
  }
  const originDecision = legacy ? record.originDecision : record.id;
  if (typeof originDecision === 'string' && /^[\w-]{1,128}$/.test(originDecision)) result.originDecision = originDecision;
  if (Array.isArray(record.why)) result.why = record.why.filter(value => !hasLocation(value));
  if (record.styles && typeof record.styles === 'object') {
    result.styles = Object.fromEntries(Object.entries(record.styles).filter(([key, value]) =>
      /^[\w-]+$/.test(key) && (typeof value === 'number' || !hasLocation(value))));
  }
  return validate(result);
}

export function preferences() {
  const dir = preferenceDir();
  let names;
  try { names = fs.readdirSync(dir); }
  catch (error) { if (error.code === 'ENOENT') return []; throw error; }
  return names.filter(name => name.endsWith('.json')).sort().map(name => portable(JSON.parse(read(path.join(dir, name)))));
}

export function rememberPreference(record) {
  const pref = portable(record);
  const dir = preferenceDir();
  fs.mkdirSync(dir, {recursive: true, mode: 0o700});
  const tmp = path.join(dir, randomUUID() + '.tmp');
  try {
    fs.writeFileSync(tmp, JSON.stringify(pref, null, 2) + '\n', {flag: 'wx', mode: 0o600});
    fs.renameSync(tmp, path.join(dir, pref.id + '.json'));
  } finally {
    fs.rmSync(tmp, {force: true});
  }
  return pref;
}

const stop = new Set('a an and are as at be by can for from how i in into is it me of on or our should that the their this to ui use we with'.split(' '));
function terms(text) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
    .map(word => word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word)
    .filter(word => !stop.has(word)));
}

function textOf(value) {
  if (Array.isArray(value)) return value.map(textOf).join(' ');
  if (value && typeof value === 'object') return Object.values(value).map(textOf).join(' ');
  return value == null ? '' : String(value);
}

function candidate(record, origin) {
  const title = terms(textOf([record.id, record.title, record.role, record.file, record.selector]));
  const body = terms(textOf([record.body, record.method, record.scope, record.content,
    record.why, record.styles, record.states, record.links, record.exceptions, record.description]));
  return {record, origin, title, body};
}

function compact(record, origin) {
  const result = {id: record.id, type: record.type, origin, scope: origin};
  for (const key of ['title','scope','scopeMode','includesFuture','exceptions','action','role','body','method','limit',
    'severity','source','module','file','selector','styles','why','status','links','createdAt','variantId','originDecision','usages','do','dont']) {
    const value = record[key];
    if (value === undefined) continue;
    if (JSON.stringify(value).length <= 640) result[key] = value;
    else {
      result.truncated = true;
      if (typeof value === 'string') result[key] = value.slice(0, 600) + '…';
      else if (Array.isArray(value)) result[key] = value.slice(0, 3).filter(v => JSON.stringify(v).length <= 200);
      else result[key] = Object.fromEntries(Object.entries(value).slice(0, 8)
        .filter(pair => JSON.stringify(pair).length <= 80));
    }
  }
  if (record.type === 'rule' && record.severity === 'error') result.requirement = true;
  return result;
}

// Only compare overlapping, explicit choices for the same role. Sharing a word
// with another record is enough for retrieval, never enough to declare conflict.
function divergent(local, personal) {
  if (local.action !== 'adopt' || !local.role || local.role !== personal.role) return false;
  return Object.entries(local.styles ?? {}).some(([key, value]) =>
    Object.hasOwn(personal.styles ?? {}, key) && !isDeepStrictEqual(value, personal.styles[key]));
}

export function guidance(targetRoot, projectRoot, query, limit = 8) {
  if (typeof query !== 'string') throw new TypeError('Expected text query');
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Expected nonnegative integer limit');
  const words = terms(query);
  if (!words.size || !limit) return [];

  const entries = [...rules, ...methods].map(record => candidate(record, 'default'));
  const personal = preferences();
  entries.push(...personal.map(record => candidate(record, 'user')));
  const relative = projectRoot == null ? null : path.relative(projectRoot, targetRoot);
  if (relative !== null && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative)) {
    const seeds = new Map([...rules, ...personal].map(record => [record.id, record]));
    const records = fs.existsSync(path.join(projectRoot, 'holz.config.json'))
      ? context(projectRoot, query, Math.min(Number.MAX_SAFE_INTEGER, limit + rules.length)).map(hit => get(projectRoot, hit.id))
      : list(projectRoot);
    for (const record of records) {
      if (isDeepStrictEqual(record, seeds.get(record.id))) continue;
      // A legacy init --preferences import is a snapshot of a live preference.
      if (record.originDecision && personal.some(pref => pref.id === record.id)) continue;
      entries.push(candidate(record, 'project'));
    }
  }

  const weights = new Map();
  for (const word of words) {
    const count = entries.filter(e => e.title.has(word) || e.body.has(word)).length;
    weights.set(word, Math.log1p(entries.length / (1 + count)));
  }
  const hits = [];
  const files = query.match(/(?:[\w.-]+\/)*[\w-]+\.(?:html?|css|scss|jsx?|tsx?|vue|svelte|swift|kt|dart)\b/gi) ?? [];
  const selectors = query.match(/#[\w-]+/g) ?? [];
  const identifiesUsage = usage => usage && (!files.length || files.includes(usage.file)) &&
    (!selectors.length || selectors.includes(usage.selector));
  for (const entry of entries) {
    const {record, origin, title, body} = entry;
    let score = 0;
    let strong = false;
    for (const [word, weight] of weights) {
      if (title.has(word)) { score += 4 * weight; strong = true; }
      else if (body.has(word)) score += weight;
    }
    if (!score && origin !== 'project') continue;
    const scope = record.scope ?? record.usages;
    if (origin === 'project' && record.type === 'decision' && Array.isArray(scope) && !record.includesFuture &&
        (files.length || selectors.length) && !scope.some(identifiesUsage)) continue;
    const result = compact(record, origin);
    const excepted = selectors.length && Array.isArray(record.exceptions) && record.exceptions.some(identifiesUsage);
    if (excepted) result.excepted = true;
    if (origin === 'project' && record.type === 'decision' && !excepted && strong) {
      const conflicts = personal.filter(pref => divergent(record, pref)).map(pref => pref.id);
      if (conflicts.length) result.conflictsWith = conflicts.slice(0, 4);
    }
    // Give directly named requirements priority. Other choices compete on
    // relevance, with local decisions ahead of personal taste on comparable hits.
    const priority = strong && result.requirement ? 3 : strong && record.type === 'decision' ? 2 :
      strong && origin === 'user' ? 1 : 0;
    hits.push({result, score, priority, record});
  }
  hits.sort((a,b) => b.priority - a.priority || b.score - a.score ||
    String(b.result.createdAt ?? '').localeCompare(String(a.result.createdAt ?? '')) || a.result.id.localeCompare(b.result.id));
  const selected = hits.filter(hit => hit.score > 0).slice(0, limit);
  if (limit > 1 && selected.length) {
    const anchors = selected.slice(0, limit - 1).filter(hit => hit.result.origin === 'project');
    const linked = hits.find(hit => hit.result.origin === 'project' && !anchors.includes(hit) &&
      anchors.some(({record}) => record.links?.includes(hit.record.id) || hit.record.links?.includes(record.id)));
    if (linked && !selected.includes(linked)) {
      if (selected.length === limit) selected.pop();
      selected.push(linked);
    }
  }
  return selected.map(hit => hit.result);
}
