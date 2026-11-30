import {
  closeSync, existsSync, linkSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const readJSON = path => JSON.parse(readFileSync(path, 'utf8'));
const schema = readJSON(new URL('../schemas/record.schema.json', import.meta.url));
const idPattern = new RegExp(schema.$defs.id.pattern);
const isId = id => typeof id === 'string' && idPattern.test(id);
const directory = root => join(resolve(root), '.holz');
const records = root => join(directory(root), 'records');
const projectConfig = root => join(resolve(root), 'holz.config.json');

function userConfig() {
  const xdg = process.env.XDG_CONFIG_HOME;
  return join(xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.config'), 'holz-ui', 'config.json');
}

export function validate(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) || !isId(record.id)) throw new TypeError('Invalid record id');
  if (!schema.properties.type.enum.includes(record.type)) throw new TypeError('Invalid record type');
  if (typeof record.title !== 'string' || !record.title.trim()) throw new TypeError('Expected a nonblank title');
  if ('links' in record && (!Array.isArray(record.links) || !Array.from(record.links).every(isId)
      || new Set(record.links).size !== record.links.length)) throw new TypeError('Invalid record links');
  return record;
}

function writeJSON(path, value, replace = false) {
  const tmp = join(dirname(path), '.' + randomUUID() + '.tmp');
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try {
      writeFileSync(fd, JSON.stringify(value, null, 2) + '\n');
    } finally {
      closeSync(fd);
    }
    if (replace) renameSync(tmp, path);
    else {
      try { linkSync(tmp, path); }
      catch (err) { if (err.code !== 'EEXIST') throw err; }
    }
  } finally {
    rmSync(tmp, { force: true });
  }
}

function settings(path) {
  try { return checkSettings(readJSON(path), path); }
  catch (err) { if (err.code === 'ENOENT') return {}; throw err; }
}

function checkSettings(data, path) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new TypeError('Invalid config: ' + path);
  if ('sources' in data && (!Array.isArray(data.sources) || !data.sources.every(s => typeof s === 'string' && s.trim())))
    throw new TypeError('Invalid config sources: ' + path);
  return data;
}

export function config(root) {
  return { sources: ['.'], ...settings(userConfig()), ...settings(projectConfig(root)) };
}

export function init(root, options = {}) {
  mkdirSync(records(root), { recursive: true });
  const path = projectConfig(root);
  writeJSON(path, checkSettings(options.config ?? {}, path));
  if (options.rulesFile) {
    const seeds = readJSON(options.rulesFile);
    if (!Array.isArray(seeds)) throw new TypeError('Expected rules array');
    seeds.forEach(validate);
    for (const seed of seeds) writeJSON(join(records(root), seed.id + '.json'), seed);
  }
  return config(root);
}

export function put(root, record) {
  // Snapshot the JSON representation that readers will receive.
  validate(record);
  const value = validate(JSON.parse(JSON.stringify(record)));
  mkdirSync(records(root), { recursive: true });
  writeJSON(join(records(root), value.id + '.json'), value, true);
  return value;
}

function recordIds(root) {
  let names;
  try { names = readdirSync(records(root)); }
  catch (err) { if (err.code === 'ENOENT') return []; throw err; }
  return names.filter(n => n.endsWith('.json')).map(n => {
    const id = n.slice(0, -5);
    if (!isId(id)) throw new Error('Invalid record filename: ' + n);
    return id;
  }).sort();
}

function recordStat(path) {
  const st = lstatSync(path, { bigint: true });
  if (!st.isFile()) throw new Error('Expected regular record file: ' + path);
  return st;
}

function readRecord(path, id) {
  const record = validate(readJSON(path));
  if (id !== record.id) throw new Error('Record id disagrees with filename: ' + path);
  return record;
}

export function list(root) {
  return recordIds(root).map(id => get(root, id));
}

export function get(root, id) {
  if (!isId(id)) throw new TypeError('Invalid record id');
  const path = join(records(root), id + '.json');
  recordStat(path);
  return readRecord(path, id);
}

function searchable(value) {
  if (value === null) return '';
  if (typeof value === 'object') return Object.values(value).map(searchable).join(' ');
  return String(value);
}

const jsonBytes = value => Buffer.byteLength(JSON.stringify(value));
const priority = [
  'file', 'path', 'links', 'action', 'scopeMode', 'includesFuture', 'exceptions',
  'scope', 'why', 'styles', 'role', 'do', 'dont', 'body', 'method', 'limit',
  'rationale', 'source', 'sources', 'examples', 'fixture', 'image',
];

function projection(record) {
  let truncated = Object.hasOwn(record, 'truncated');
  function preview(value, budget, depth = 0) {
    if (typeof value === 'string') {
      let result = '';
      let bytes = 2;
      for (const char of value) {
        bytes += jsonBytes(char) - 2;
        if (bytes > budget - 3) {
          truncated = true;
          return result + '…';
        }
        result += char;
      }
      return result;
    }
    if (value === null || typeof value !== 'object') return value;
    const array = Array.isArray(value);
    const out = array ? [] : Object.create(null);
    for (const key of Object.keys(value)) {
      const overhead = (array ? 0 : jsonBytes(key) + 1) + 1;
      const remaining = budget - jsonBytes(out) - overhead;
      if (depth >= 4 || remaining < 32) {
        truncated = true;
        break;
      }
      const item = preview(value[key], remaining, depth + 1);
      if (array) out.push(item);
      else out[key] = item;
    }
    return out;
  }
  const out = Object.assign(Object.create(null), {
    id: record.id, type: record.type, title: preview(record.title, 320),
  });
  for (const key of new Set([...priority, ...Object.keys(record)])) {
    if (key === 'truncated' || Object.hasOwn(out, key) || !Object.hasOwn(record, key)) continue;
    // Reserve space for the truncation flag and punctuation.
    const remaining = 4096 - jsonBytes(out) - jsonBytes(key) - 24;
    if (remaining < 32) { truncated = true; continue; }
    if (key === 'links') {
      out.links = [];
      let used = 2;
      for (const id of record.links) {
        used += jsonBytes(id) + 1;
        if (used > Math.min(remaining, 640)) { truncated = true; break; }
        out.links.push(id);
      }
    } else out[key] = preview(record[key], Math.min(remaining, 640));
  }
  if (truncated) out.truncated = true;
  return JSON.stringify(out);
}

function refresh(db, root) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS docs(id TEXT PRIMARY KEY, stamp TEXT, type TEXT, title TEXT, preview TEXT);
    CREATE VIRTUAL TABLE IF NOT EXISTS search USING fts5(id, title, body);
    CREATE TABLE IF NOT EXISTS edges(src TEXT, dst TEXT, PRIMARY KEY(src, dst));
    CREATE INDEX IF NOT EXISTS edges_dst ON edges(dst);
  `);
  if (!db.prepare('PRAGMA table_info(docs)').all().some(column => column.name === 'preview')) {
    db.exec("ALTER TABLE docs ADD COLUMN preview TEXT; UPDATE docs SET stamp=''");
  }
  const previous = new Map(db.prepare('SELECT id, stamp FROM docs').all().map(row => [row.id, row.stamp]));
  const removeText = db.prepare('DELETE FROM search WHERE rowid=(SELECT rowid FROM docs WHERE id=?)');
  const removeEdges = db.prepare('DELETE FROM edges WHERE src=?');
  const removeDoc = db.prepare('DELETE FROM docs WHERE id=?');
  function forget(id) {
    removeText.run(id);
    removeEdges.run(id);
    removeDoc.run(id);
  }
  const save = db.prepare('INSERT INTO docs VALUES(?,?,?,?,?)');
  const index = db.prepare('INSERT INTO search(rowid,id,title,body) VALUES(?,?,?,?)');
  const edge = db.prepare('INSERT INTO edges VALUES(?,?)');
  for (const id of recordIds(root)) {
    const path = join(records(root), id + '.json');
    const st = recordStat(path);
    const stamp = [st.dev, st.ino, st.size, st.mtimeNs, st.ctimeNs].join('/');
    const old = previous.get(id);
    previous.delete(id);
    if (old === stamp) continue;
    const record = readRecord(path, id);
    const { title, links = [], ...fields } = record;
    if (old !== undefined) forget(id);
    const { lastInsertRowid } = save.run(id, stamp, fields.type, title, projection(record));
    index.run(lastInsertRowid, id, title, searchable(fields));
    for (const dst of links) edge.run(id, dst);
  }
  for (const id of previous.keys()) forget(id);
}

function withIndex(root, lookup) {
  const db = new DatabaseSync(join(directory(root), 'index.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout=5000; BEGIN IMMEDIATE');
    refresh(db, root);
    const result = lookup(db);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}

const searchQuery = terms => [...new Set(terms)].map(t => '"' + t + '"').join(' OR ');

export function indexedGuidance(root, query) {
  if (!existsSync(records(root))) return {records: [], scores: new Map()};
  const terms = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  const result = withIndex(root, db => ({
    records: db.prepare('SELECT preview FROM docs ORDER BY id').all().map(row => JSON.parse(row.preview)),
    scores: new Map(terms.length ? db.prepare('SELECT id, rank FROM search WHERE search MATCH ?')
      .all(searchQuery(terms)).map(row => [row.id, row.rank]) : []),
  }));
  // Exact scopes and links need the full record only when its cached preview was shortened.
  result.records = result.records.map(record => record.truncated ? get(root, record.id) : record);
  return result;
}

export function context(root, query, limit = 8) {
  if (typeof query !== 'string') throw new TypeError('Expected text query');
  if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError('Expected nonnegative integer limit');
  const terms = query.match(/[\p{L}\p{N}]+/gu);
  if (!limit || !terms || !existsSync(records(root))) return [];
  return withIndex(root, db => {
    const hits = db.prepare(`
      SELECT d.id, rank AS score, d.preview FROM search JOIN docs d ON d.rowid=search.rowid
      WHERE search MATCH ? ORDER BY score, d.id LIMIT ?
    `).all(searchQuery(terms), limit);
    const anchors = hits.slice(0, Math.max(1, limit - 1));
    const neighbors = anchors.length && limit > 1 ? db.prepare(`
      WITH hits AS (SELECT value->>'id' AS id, value->>'score' AS score FROM json_each(?)),
      adjacent(id, score) AS (
        SELECT e.dst, h.score FROM hits h JOIN edges e ON e.src=h.id UNION ALL
        SELECT e.src, h.score FROM hits h JOIN edges e ON e.dst=h.id
      )
      SELECT d.preview FROM adjacent a JOIN docs d USING(id)
      WHERE d.id NOT IN (SELECT id FROM hits)
      GROUP BY d.id ORDER BY min(a.score), d.id LIMIT ?
    `).all(JSON.stringify(anchors.map(({ id, score }) => ({ id, score }))), limit - anchors.length) : [];
    const result = neighbors.length ? [...anchors, ...neighbors] : hits;
    return result.map(row => JSON.parse(row.preview));
  });
}
