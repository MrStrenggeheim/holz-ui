import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {guidance, rememberPreference, preferences} from '../lib/guidance.mjs';
import {init, put} from '../lib/store.mjs';

function fixture(t) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'holz-guidance-'));
  t.after(() => fs.rmSync(temp, {recursive:true, force:true}));
  const xdg = path.join(temp, 'config');
  const before = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = xdg;
  t.after(() => {
    if (before === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = before;
  });
  const target = path.join(temp, 'workspace');
  fs.mkdirSync(target);
  return {target, xdg};
}

const location = {file:'editor.html', selector:'#save'};
const choice = {id:'save-style', type:'decision', title:'Save contrast treatment', role:'save',
  styles:{color:'navy'}, action:'adopt', why:['Legibility'], scope:[location], scopeMode:'selected'};

for (const project of [false,true]) {
  for (const user of [false,true]) {
    test('guidance with project=' + project + ' and user=' + user, t => {
      const {target, xdg} = fixture(t);
      if (project) {
        init(target);
        put(target, {...choice, id:'local', styles:{color:'black'}});
      }
      if (user) rememberPreference(choice);
      const records = guidance(target, project ? target : null, 'save contrast');
      const origins = new Set(records.map(r => r.origin));
      assert.deepEqual(origins, new Set(['default', ...(project ? ['project'] : []), ...(user ? ['user'] : [])]));
      assert.equal(records.filter(r => r.id === 'text-contrast').length, 1);
      const requirement = records.find(r => r.id === 'text-contrast');
      assert(requirement.requirement && requirement.scope && requirement.limit && requirement.source);
      assert.equal(guidance(target, project ? target : null, 'save contrast', 1)[0].id, 'text-contrast');
      if (project) {
        const local = records.find(r => r.id === 'local');
        assert.deepEqual(local.scope, [location]);
        assert.deepEqual(local.conflictsWith, user ? ['pref-save-style'] : undefined);
        if (user) assert(records.indexOf(local) < records.findIndex(r => r.origin === 'user'));
      }
      assert.equal(fs.existsSync(xdg), user);
      assert.equal(fs.existsSync(path.join(target, '.holz/index.sqlite')), project);
      if (!project) assert.deepEqual(fs.readdirSync(target), []);
    });
  }
}

test('a query leaves a partially initialized record directory untouched', t => {
  const {target, xdg} = fixture(t);
  put(target, choice);
  assert(guidance(target, target, 'save').some(r => r.id === choice.id));
  assert.deepEqual(fs.readdirSync(path.join(target, '.holz')), ['records']);
  assert.equal(fs.existsSync(xdg), false);
});

test('ranking distinguishes scoped differences, agreement and unrelated roles', t => {
  const {target} = fixture(t);
  init(target);
  const pref = rememberPreference(choice);
  put(target, {...choice, id:'same-style'});
  put(target, {...choice, id:'unrelated', role:'cancel', styles:{color:'purple'}});
  put(target, {...choice, id:'partial', styles:{padding:'4px'}});
  put(target, {...choice, id:'adoption', scopeMode:'project', includesFuture:true,
    exceptions:[{file:'editor.html', selector:'#legacy'}], styles:{color:'teal'}});
  const hits = guidance(target, target, 'save', 30);
  assert.deepEqual(hits.filter(r => r.conflictsWith).map(r => r.id), ['adoption']);
  assert.deepEqual(hits.find(r => r.id === 'adoption').conflictsWith, [pref.id]);
  const excluded = guidance(target, target, 'save editor.html #legacy', 30);
  assert.equal(excluded.some(r => r.id === 'same-style'), false);
  const adoption = excluded.find(r => r.id === 'adoption');
  assert(adoption.excepted && !adoption.conflictsWith);
  assert.deepEqual(adoption.exceptions, [{file:'editor.html', selector:'#legacy'}]);
  assert.deepEqual(guidance(target, target, 'astrophysics'), []);
  assert.deepEqual(guidance(target, target, 'the'), []);
  assert.deepEqual(guidance(target, target, 'save', 0), []);
  assert.throws(() => guidance(target, target, 'save', -1), RangeError);
});

test('legacy preference files are live and transferable; location details stay in the project', t => {
  const {target, xdg} = fixture(t);
  const dir = path.join(xdg, 'holz-ui/preferences');
  fs.mkdirSync(dir, {recursive:true});
  const legacy = {id:'pref-original', type:'guideline', originDecision:'original',
    title:'Save treatment', role:'save', styles:{color:'gray'}, why:['Contrast']};
  const file = path.join(dir, 'pref-original.json');
  fs.writeFileSync(file, JSON.stringify(legacy));
  assert.deepEqual(preferences(), [legacy]);
  init(target);
  put(target, legacy);
  legacy.styles.color = 'pink';
  fs.writeFileSync(file, JSON.stringify(legacy));
  const hits = guidance(target, target, 'save').filter(r => r.id === legacy.id);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].origin, 'user');
  assert.equal(hits[0].styles.color, 'pink');

  const saved = rememberPreference({...choice, title:'Save in src/editor.html', file:'src/editor.html',
    styles:{color:'navy', backgroundImage:'url(/private/logo.svg)'}, links:['logo'],
    scope:[location], exceptions:[location], why:['Legibility','src/editor.html']});
  assert.deepEqual(saved.styles, {color:'navy'});
  assert.deepEqual(saved.why, ['Legibility']);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, saved.id + '.json'),'utf8'), /editor\.html|#save|logo\.svg|scope|exceptions|links/);
  assert.throws(() => rememberPreference({...choice, action:'defer'}));
});

test('both standalone skill copies contain every linked module and the packaged rulebook', t => {
  const {target} = fixture(t);
  const root = fileURLToPath(new URL('../', import.meta.url));
  const canonical = path.join(root, 'integration/skills/holz-ui');
  const plugin = path.join(root, 'integration/claude/skills/holz-ui');
  fs.cpSync(plugin, target, {recursive:true});
  const skill = fs.readFileSync(path.join(target, 'SKILL.md'), 'utf8');
  assert.equal(skill, fs.readFileSync(path.join(canonical, 'SKILL.md'), 'utf8'));
  const refs = [...skill.matchAll(/\]\((references\/[^)]+)\)/g)].map(m => m[1]);
  assert(refs.includes('references/verification.md'));
  for (const ref of refs) {
    const portable = fs.readFileSync(path.join(target, ref), 'utf8');
    assert.equal(portable, fs.readFileSync(path.join(canonical, ref), 'utf8'));
    if (ref.endsWith('.json')) assert.equal(portable, fs.readFileSync(path.join(root, 'data/rules.json'), 'utf8'));
    else {
      assert.match(portable, /https:\/\//);
      const hits = guidance(target, null, portable.split('\n')[0], 8);
      const module = hits.find(r => r.module === ref);
      assert(module?.source && module.body);
    }
  }
});
