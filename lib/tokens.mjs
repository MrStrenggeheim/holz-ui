import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { get, put, validate } from './store.mjs';

const format = 'DTCG 2025.10';
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function existing(root, id) {
  try { return get(root, id); }
  catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
}

function collect(document, themeId) {
  const tokens = new Map();
  function visit(node, segments, inherited) {
    const path = segments.join('.');
    if (!object(node)) throw new Error('Expected token or group at ' + path);
    if (Object.hasOwn(node, '$extends')) throw new Error('Unsupported group extension at ' + path);
    if ('$type' in node && (typeof node.$type !== 'string' || !node.$type.trim()))
      throw new Error('Invalid $type at ' + path);
    if ('$value' in node || '$ref' in node) {
      if (!segments.length || ('$value' in node && '$ref' in node) ||
          Object.keys(node).some(k => !k.startsWith('$') || k === '$root'))
        throw new Error('Invalid token structure at ' + path);
      const hash = createHash('sha256').update(JSON.stringify([themeId, segments])).digest('hex');
      tokens.set(path, { id: 'token-' + hash.slice(0, 32), path, node, inherited });
      return;
    }
    if (segments.at(-1) === '$root') throw new Error('Expected a $root token at ' + path);
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$') && key !== '$root') continue;
      if (!key.trim() || /[.{}]/u.test(key)) throw new Error('Invalid token or group name: ' + key);
      visit(child, [...segments, key], node.$type ?? inherited);
    }
  }
  visit(document, [], undefined);
  return tokens;
}

function pointer(ref, tokens) {
  if (typeof ref !== 'string' || !ref.startsWith('#/')) throw new Error('Expected local $ref: ' + ref);
  const parts = decodeURIComponent(ref.slice(1)).slice(1).split('/').map(part => {
    if (/~(?![01])/.test(part)) throw new Error('Invalid JSON Pointer escape: ' + ref);
    return part.replaceAll('~1', '/').replaceAll('~0', '~');
  });
  const index = parts.indexOf('$value');
  const path = parts.slice(0, index).join('.');
  const target = tokens.get(path);
  if (index < 1 || !target || parts.slice(0, index).some(key => key.includes('.')))
    throw new Error('Unknown token value pointer: ' + ref);
  return { target, keys: parts.slice(index + 1) };
}

function resolveTokens(tokens) {
  const active = new Set();
  function evaluate(token) {
    if (token.result) return token.result;
    if (active.has(token)) throw new Error('Circular token reference at ' + token.path);
    active.add(token);
    const links = new Set();
    let aliasType;
    function valueOf(value, whole = false) {
      const alias = typeof value === 'string' && /^\{([^{}]+)\}$/u.exec(value);
      if (alias || (object(value) && '$ref' in value)) {
        let target, keys;
        if (alias) {
          target = tokens.get(alias[1]);
          if (!target) throw new Error('Unknown token reference: ' + value);
          keys = [];
        } else {
          if (Object.keys(value).length !== 1) throw new Error('Unexpected $ref siblings at ' + token.path);
          ({ target, keys } = pointer(value.$ref, tokens));
        }
        const resolved = evaluate(target);
        links.add(target.id);
        if (whole && !keys.length) aliasType = resolved.type;
        let item = resolved.value;
        for (const key of keys) {
          if ((!object(item) && !Array.isArray(item)) || !Object.hasOwn(item, key) ||
              (Array.isArray(item) && !/^(0|[1-9]\d*)$/.test(key)))
            throw new Error('Unknown value property in ' + value.$ref);
          item = item[key];
        }
        return item;
      }
      if (Array.isArray(value)) return value.map(item => valueOf(item));
      if (object(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, valueOf(v)]));
      return value;
    }
    const raw = '$ref' in token.node ? { $ref: token.node.$ref } : token.node.$value;
    const value = valueOf(raw, true);
    const type = token.node.$type ?? aliasType ?? token.inherited;
    if (!type) throw new Error('Missing token type at ' + token.path);
    token.result = { raw, value, type, links: [...links].sort() };
    active.delete(token);
    return token.result;
  }
  for (const token of tokens.values()) evaluate(token);
}

export function importTokens(root, file, themeId) {
  const theme = validate({ id: themeId, type: 'theme', title: themeId });
  const absolute = resolve(root, file);
  const source = relative(root, absolute);
  const tokens = collect(JSON.parse(readFileSync(absolute, 'utf8')), themeId);
  resolveTokens(tokens);
  const priorTheme = existing(root, themeId);
  if (priorTheme && priorTheme.type !== 'theme') throw new Error('Theme ID in use: ' + themeId);

  const pending = [];
  const report = { themeId, tokenIds: [], created: 0, updated: 0, unchanged: 0 };
  for (const path of [...tokens.keys()].sort()) {
    const { id, node, result } = tokens.get(path);
    const prior = existing(root, id);
    if (themeId === id || (prior && (prior.type !== 'token' || prior.sourceFormat !== format ||
        prior.themeId !== themeId || prior.path !== path || prior.file !== source)))
      throw new Error('Imported token conflicts with existing record: ' + path);
    const record = validate({
      ...prior, id, type: 'token', title: path, path, file: source, themeId,
      tokenType: result.type, value: result.raw, resolvedValue: result.value,
      sourceFormat: format, dtcg: node, links: [themeId, ...result.links],
    });
    report.tokenIds.push(id);
    if (isDeepStrictEqual(prior, record)) report.unchanged++;
    else {
      pending.push(record);
      if (prior) report.updated++;
      else report.created++;
    }
  }
  if (!priorTheme) put(root, theme);
  for (const record of pending) put(root, record);
  return report;
}
