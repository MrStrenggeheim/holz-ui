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

const ignored = new Set(['node_modules', 'bower_components', 'vendor', '.git', '.holz', 'dist', 'build',
  'artifacts', 'coverage', '.next', '.nuxt', '.output', '.svelte-kit', '.astro', '.cache', '.turbo',
  '.venv', 'venv', '__pycache__', 'target', 'out', '.yarn', '.pnpm-store', '.parcel-cache',
  'playwright-report', 'test-results']);

export function sourceFiles(root, sources, accept = () => true) {
  const found = new Set();
  function visit(entry, stat) {
    if (stat.isDirectory()) {
      for (const child of fs.readdirSync(entry, { withFileTypes: true })) {
        if (!ignored.has(child.name)) visit(path.join(entry, child.name), child);
      }
    } else if (stat.isFile() && accept(entry)) found.add(path.relative(root,entry));
  }
  for (const source of sources) {
    const entry = inside(root, source);
    if (path.relative(root, entry).split(path.sep).some(part => ignored.has(part))) continue;
    if (fs.existsSync(entry) && fs.realpathSync(entry) === path.join(fs.realpathSync(root), path.relative(root, entry)))
      visit(entry, fs.lstatSync(entry));
  }
  return [...found].sort();
}
