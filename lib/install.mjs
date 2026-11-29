import fs from 'node:fs';
import os from 'node:os';
import {createHash, randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const bundled = name => fileURLToPath(new URL('../' + name, import.meta.url));
const skill = bundled('integration/skills/holz-ui');
const packageDir = path.dirname(bundled('package.json'));
const manifest = dir => JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));

function runtimePaths(home) {
  const base = path.join(home, '.local/share/holz-ui');
  const current = path.join(base, 'current');
  return {base, current, releases: path.join(base, 'releases'), cli: path.join(current, 'bin/holz.mjs'),
    skill: path.join(current, 'integration/skills/holz-ui'), plugin: path.join(current, 'integration/claude')};
}

// npm exec may hoist dependencies beside Holz instead of under its package directory.
function copyDependencies(source, dest, seen = new Map()) {
  const pkg = manifest(source);
  const resolve = createRequire(path.join(source, 'package.json')).resolve;
  for (const name of Object.keys({...pkg.dependencies, ...pkg.optionalDependencies})) {
    const found = resolve.paths(name)?.map(dir => path.join(dir, name))
      .find(dir => fs.existsSync(path.join(dir, 'package.json')));
    if (!found) {
      if (Object.hasOwn(pkg.optionalDependencies || {}, name)) continue;
      throw Error('Missing installed dependency ' + name + ' of ' + pkg.name);
    }
    const real = fs.realpathSync(found);
    const target = path.join(dest, 'node_modules', name);
    fs.mkdirSync(path.dirname(target), {recursive: true});
    if (seen.has(real)) {
      fs.symlinkSync(path.relative(path.dirname(target), seen.get(real)), target, 'dir');
      continue;
    }
    seen.set(real, target);
    fs.cpSync(real, target, {recursive: true, dereference: true, filter: file => path.basename(file) !== 'node_modules'});
    copyDependencies(real, target, seen);
  }
}

function fingerprint(dir) {
  const hash = createHash('sha256');
  function visit(folder) {
    for (const name of fs.readdirSync(folder).sort()) {
      const file = path.join(folder, name);
      const stat = fs.lstatSync(file);
      const content = stat.isSymbolicLink() ? fs.readlinkSync(file)
        : stat.isFile() ? createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '';
      hash.update(JSON.stringify([path.relative(dir, file), stat.mode & 0o111, content]));
      if (stat.isDirectory()) visit(file);
    }
  }
  visit(dir);
  return hash.digest('hex');
}

function installRuntime(paths) {
  const active = fs.lstatSync(paths.current, {throwIfNoEntry: false});
  if (active) {
    if (!active.isSymbolicLink() || !/^releases\/[a-f0-9]{64}$/.test(fs.readlinkSync(paths.current))) {
      throw Error('Another installation occupies ' + paths.current);
    }
    if (fs.existsSync(paths.current) && fs.realpathSync(paths.current) === packageDir) return;
  }
  fs.mkdirSync(paths.releases, {recursive: true});
  const stage = fs.mkdtempSync(path.join(paths.releases, '.install-'));
  const pointer = path.join(paths.base, '.current-' + randomUUID());
  try {
    const pkg = manifest(packageDir);
    for (const name of ['package.json', ...pkg.files]) {
      fs.cpSync(path.join(packageDir, name), path.join(stage, name), {recursive: true, dereference: true});
    }
    copyDependencies(packageDir, stage);
    const key = fingerprint(stage);
    const release = path.join(paths.releases, key);
    try {
      fs.renameSync(stage, release);
    } catch (error) {
      if (!['EEXIST', 'ENOTEMPTY'].includes(error.code)) throw error;
    }
    fs.symlinkSync(path.join('releases', key), pointer, 'dir');
    fs.renameSync(pointer, paths.current);
  } finally {
    fs.rmSync(stage, {recursive: true, force: true});
    fs.rmSync(pointer, {force: true});
  }
}

function status(destination, source) {
  const entry = fs.lstatSync(destination, {throwIfNoEntry: false});
  if (!entry) return 'absent';
  if (!entry.isSymbolicLink()) return 'occupied';
  try {
    return fs.realpathSync(destination) === fs.realpathSync(source) ? 'linked' : 'occupied';
  } catch (error) {
    if (error.code === 'ENOENT') return 'broken';
    throw error;
  }
}

function executable(name, env) {
  for (const dir of (env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const candidate = path.resolve(dir, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch (error) {
      if (!['ENOENT', 'EACCES', 'ENOTDIR'].includes(error.code)) throw error;
    }
  }
  return null;
}

export function doctor({home = os.homedir(), env = process.env} = {}) {
  const runtime = runtimePaths(home);
  const canonical = path.join(home, '.agents/skills/holz-ui');
  const command = path.join(home, '.local/bin/holz');
  const claude = env.CLAUDE_CONFIG_DIR || path.join(home, '.claude');
  const codex = env.CODEX_HOME || path.join(home, '.codex');
  const item = (destination, source) => ({path: destination, status: status(destination, source)});
  return {
    runtime: {path: runtime.current, release: fs.existsSync(runtime.current) ? fs.realpathSync(runtime.current) : null},
    cli: {...item(command, runtime.cli), onPath: executable('holz', env)},
    skill: item(canonical, runtime.skill),
    codex: {root: codex, detected: fs.existsSync(codex), skill: canonical},
    claude: {root: claude, detected: fs.existsSync(claude),
      skill: item(path.join(claude, 'skills/holz-ui'), runtime.skill),
      plugin: item(path.join(claude, 'skills/holz-ui-hooks'), runtime.plugin),
      sessionArgs: ['--plugin-dir', runtime.plugin]}
  };
}

export function installUser({home = os.homedir(), env = process.env, claudePlugin = env.HOLZ_CLAUDE_PLUGIN === '1'} = {}) {
  const before = doctor({home, env});
  const runtime = runtimePaths(home);
  const entries = [[before.cli, runtime.cli, 'file'], [before.skill, runtime.skill, 'dir']];
  if (before.claude.detected) entries.push([before.claude.skill, before.skill.path, 'dir']);
  if (claudePlugin) {
    const binary = executable('claude', env);
    const help = binary && spawnSync(binary, ['plugin', '--help'], {
      env: {...env, HOME: home}, encoding: 'utf8', timeout: 5000
    });
    if (!before.claude.detected || help?.status !== 0 || !help.stdout.includes('skills-dir')) {
      throw Error('Claude skills-dir plugin discovery unavailable. Use claude --plugin-dir ' + bundled('integration/claude'));
    }
    entries.push([before.claude.plugin, runtime.plugin, 'dir']);
  }
  for (const [entry] of entries) {
    if (!['absent', 'linked'].includes(entry.status)) throw Error('Another installation occupies ' + entry.path);
  }
  installRuntime(runtime);
  for (const [entry, source, type] of entries) {
    if (entry.status === 'linked') continue;
    fs.mkdirSync(path.dirname(entry.path), {recursive: true});
    try {
      fs.symlinkSync(source, entry.path, type);
    } catch (error) {
      if (error.code !== 'EEXIST' || status(entry.path, source) !== 'linked') throw error;
    }
  }
  return doctor({home, env});
}

export function installAgent(root) {
  const snippet='<!-- holz-ui:start -->\nFor UI tasks run `holz context "<task>"` before editing. Follow .holz/agent.md for visual choices, review and checks.\n<!-- holz-ui:end -->';
  const dest=path.join(root,'AGENTS.md');
  // Shared instruction files are sometimes symlinked across unrelated projects.
  if(fs.lstatSync(dest,{throwIfNoEntry:false})?.isSymbolicLink()) {
    process.stderr.write('Holz project entry: .holz/agent.md (existing AGENTS.md is a shared symlink).\n');
  } else {
    const before=fs.existsSync(dest)?fs.readFileSync(dest,'utf8'):'';
    if(!before.includes('<!-- holz-ui:start -->')) fs.writeFileSync(dest,before+(before?'\n\n':'')+snippet+'\n');
  }
  const projectSkill=path.join(root,'.holz','skills','holz-ui');
  fs.cpSync(skill,projectSkill,{recursive:true});
  fs.writeFileSync(path.join(root,'.holz','agent.md'),'Follow the [Holz UI skill](skills/holz-ui/SKILL.md) for visual choices, review and checks.\n');
}

export function linkUserSkill(home, skill) {
  for (const base of ['.agents/skills','.claude/skills']) {
    const parent=path.join(home,base);
    const dest=path.join(parent,'holz-ui');
    fs.mkdirSync(parent,{recursive:true});
    try {fs.symlinkSync(skill,dest,'dir');}
    catch(e) {
      if(e.code!=='EEXIST') throw e;
      if(fs.realpathSync(dest)!==fs.realpathSync(skill)) throw Error('Another skill already occupies '+dest);
    }
  }
}
