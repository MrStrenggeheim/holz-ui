import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';

export function inside(root, relative) {
  if (typeof relative !== 'string' || !relative || path.isAbsolute(relative)) throw Error('Expected a project-relative path');
  const full = path.resolve(root, relative);
  const rel = path.relative(root, full);
  if (rel.startsWith('..' + path.sep) || rel === '..') throw Error('Path leaves project: ' + relative);
  return full;
}

export function changedFiles(root) {
  const git = args => execFileSync('git', args, {cwd:root,encoding:'utf8',stdio:['ignore','pipe','ignore']}).split('\0').filter(Boolean);
  try {
    return new Set([...git(['diff','--name-only','-z']),...git(['diff','--cached','--name-only','-z']),...git(['ls-files','--others','--exclude-standard','-z'])]);
  } catch { return null; }
}

export function sourceFiles(root, sources) {
  const found = new Set();
  function visit(rel) {
    const entry = inside(root,rel);
    if (!fs.existsSync(entry)) return;
    const stat = fs.lstatSync(entry);
    if (stat.isSymbolicLink()) return;
    if (stat.isDirectory()) {
      for(const name of fs.readdirSync(entry)) {
        if (!['node_modules','.git','.holz','dist','build','artifacts'].includes(name)) visit(path.join(rel,name));
      }
    } else if (stat.isFile()) found.add(path.relative(root,entry));
  }
  for(const entry of sources) visit(entry);
  return [...found].sort();
}
