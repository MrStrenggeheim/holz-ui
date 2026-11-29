import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';
import {doctor, installUser, installAgent} from '../lib/install.mjs';
import {pathToFileURL} from 'node:url';

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holz-install-'));
  t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  const bin = path.join(home, '.local/bin');
  const env = {HOME: home, PATH: bin + path.delimiter + path.dirname(process.execPath)};
  return {home, bin, env};
}

test('install exposes the CLI and entire skill tree, and reports detected roots', t => {
  const {home, bin, env} = fixture(t);
  assert.equal(doctor({home, env}).cli.status, 'absent');
  assert.deepEqual(fs.readdirSync(home), []);
  const result = installUser({home, env});
  assert.equal(result.cli.onPath, path.join(bin, 'holz'));
  assert.equal(result.skill.status, 'linked');
  assert.equal(result.claude.detected, false);
  assert.equal(result.codex.detected, false);
  assert(fs.existsSync(path.join(result.skill.path, 'references/interaction.md')));
  const run = spawnSync('holz', ['help'], {cwd: home, env, encoding: 'utf8'});
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /holz guide/);
  fs.mkdirSync(path.join(home, '.claude'));
  fs.mkdirSync(path.join(home, '.codex'));
  const detected = installUser({home, env});
  assert.equal(detected.codex.detected, true);
  assert.equal(detected.claude.skill.status, 'linked');
  assert.equal(detected.claude.plugin.status, 'absent');
  assert.deepEqual(installUser({home, env}), detected);
});

test('conflicts preserve files and prevent a partial registration', t => {
  const {home, env} = fixture(t);
  const canonical = path.join(home, '.agents/skills/holz-ui');
  fs.mkdirSync(path.dirname(canonical), {recursive: true});
  fs.writeFileSync(canonical, 'mine');
  assert.throws(() => installUser({home, env}), /occupies/);
  assert.equal(fs.readFileSync(canonical, 'utf8'), 'mine');
  assert.equal(doctor({home, env}).cli.status, 'absent');
});

test('Claude plugin registration requires opt-in and skills-dir support', t => {
  const {home, env, bin} = fixture(t);
  fs.mkdirSync(bin, {recursive: true});
  fs.mkdirSync(path.join(home, '.claude'));
  const settings = path.join(home, '.claude/settings.json');
  fs.writeFileSync(settings, '{"existing":true}');
  assert.throws(() => installUser({home, env, claudePlugin: true}), /discovery unavailable/);
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho skills-dir\n', {mode: 0o755});
  const result = installUser({home, env, claudePlugin: true});
  assert.equal(result.claude.plugin.status, 'linked');
  assert(fs.existsSync(path.join(result.claude.plugin.path, 'hooks/hooks.json')));
  assert.equal(fs.readFileSync(settings, 'utf8'), '{"existing":true}');
});

test('a project install preserves every relative skill reference', t => {
  const {home} = fixture(t);
  fs.mkdirSync(path.join(home, '.holz'));
  installAgent(home);
  const entry = path.join(home, '.holz/skills/holz-ui/SKILL.md');
  const references = [...fs.readFileSync(entry, 'utf8').matchAll(/\]\((references\/[^)]+)\)/g)];
  assert(references.length > 1);
  for (const [, relative] of references) assert(fs.statSync(path.resolve(path.dirname(entry), relative)).isFile());
});

test('npm-exec layout survives cache removal and switches releases only after a complete upgrade', async t => {
  const {home, env} = fixture(t);
  const cache = path.join(home, 'cache');
  const modules = path.join(cache, 'node_modules');
  const pkg = path.join(modules, 'holz-ui');
  const write = (file, data) => {
    fs.mkdirSync(path.dirname(file), {recursive: true});
    fs.writeFileSync(file, data);
  };
  write(path.join(pkg, 'package.json'), JSON.stringify({name: 'holz-ui', version: '1', type: 'module',
    files: ['bin','lib','integration'], dependencies: {first: '1'}}));
  write(path.join(pkg, 'lib/install.mjs'), fs.readFileSync(new URL('../lib/install.mjs', import.meta.url)));
  write(path.join(pkg, 'integration/skills/holz-ui/SKILL.md'), 'First skill');
  const entry = path.join(pkg, 'bin/holz.mjs');
  write(entry, '#!/usr/bin/env node\nimport value from "first"; console.log(value);');
  fs.chmodSync(entry, 0o755);
  write(path.join(modules, 'first/package.json'), JSON.stringify({name: 'first', dependencies: {second: '1'}}));
  write(path.join(modules, 'first/index.js'), 'module.exports = require("second");');
  write(path.join(modules, 'second/package.json'), '{"name":"second"}');
  write(path.join(modules, 'second/index.js'), 'module.exports = "one";');
  const {installUser: installFetched} = await import(pathToFileURL(path.join(pkg, 'lib/install.mjs')));
  const initial = installFetched({home, env});
  const run = () => {
    const child = spawnSync(initial.cli.path, [], {env, encoding: 'utf8'});
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    return child.stdout.trim();
  };
  assert.equal(run(), 'one');
  assert.equal(installFetched({home, env}).runtime.release, initial.runtime.release);
  fs.renameSync(path.join(modules, 'second/package.json'), path.join(modules, 'second/saved.json'));
  assert.throws(() => installFetched({home, env}), /Missing installed dependency/);
  assert.equal(doctor({home, env}).runtime.release, initial.runtime.release);
  fs.renameSync(path.join(modules, 'second/saved.json'), path.join(modules, 'second/package.json'));
  write(path.join(modules, 'second/index.js'), 'module.exports = "two";');
  write(path.join(pkg, 'integration/skills/holz-ui/SKILL.md'), 'Second skill');
  const upgrade = installFetched({home, env});
  assert.notEqual(upgrade.runtime.release, initial.runtime.release);
  fs.rmSync(cache, {recursive: true});
  assert.equal(run(), 'two');
  assert.equal(fs.readFileSync(path.join(initial.skill.path, 'SKILL.md'), 'utf8'), 'Second skill');
});
