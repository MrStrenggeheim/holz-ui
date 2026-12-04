import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {setTimeout as delay} from 'node:timers/promises';
import {playwright} from '../adapters/playwright.mjs';
import {installUser} from '../lib/install.mjs';

const cli = fileURLToPath(new URL('../bin/holz.mjs', import.meta.url));
const browsers = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache/ms-playwright');

async function client(t, installed = false) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'holz-mcp-'));
  t.after(() => fs.rmSync(home, {recursive: true, force: true}));
  const env = {...process.env, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'),
    TMPDIR: path.join(home, 'tmp'), PLAYWRIGHT_BROWSERS_PATH: browsers};
  fs.mkdirSync(env.TMPDIR);
  const project = path.join(home, 'project');
  fs.mkdirSync(project);
  const command = installed ? installUser({home, env}).cli.path : cli;
  const child = spawn(process.execPath, [command, 'mcp'], {cwd: project, env});
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  const end = once(child, 'close');
  t.after(async () => { child.stdin.end(); await end; });
  const reader = createInterface({input: child.stdout})[Symbol.asyncIterator]();
  let serial = 0;
  function write(value) { child.stdin.write(JSON.stringify({jsonrpc: '2.0', ...value}) + '\n'); }
  async function response() {
    const {value, done} = await reader.next();
    assert(!done, 'MCP closed: ' + stderr);
    return JSON.parse(value);
  }
  async function request(method, params = {}) {
    const id = ++serial;
    write({id, method, params});
    const reply = await response();
    assert.equal(reply.id, id);
    return reply;
  }
  const handshake = await request('initialize', {protocolVersion: '2025-11-25', capabilities: {}, clientInfo: {name: 'test', version: '1'}});
  assert.equal(handshake.result.protocolVersion, '2025-11-25');
  write({method: 'notifications/initialized'});
  async function call(name, args = {}) {
    const {result, error} = await request('tools/call', {name, arguments: args});
    assert(!error, JSON.stringify(error));
    assert(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  }
  return {home, project, child, request, response, call, end};
}

test('stdio negotiation, schemas, errors, guidance, audit and verification', {timeout: 30000}, async t => {
  const {project, child, request, response, call} = await client(t);
  const list = await request('tools/list');
  const advertised = new Set(list.result.tools.map(tool => tool.name));
  assert(advertised.has('init') && advertised.has('refactor'));
  child.stdin.write('malformed\n');
  assert.equal((await response()).error.code, -32700);
  assert.equal((await request('tools/call', {name: 'concept', arguments: {files: []}})).error.code, -32602);
  assert.equal((await request('unknown')).error.code, -32601);
  const guide = await call('guide', {task: 'toolbar', limit: 2});
  const context = await call('context', {task: 'toolbar', limit: 2});
  assert(guide.some(method => method.procedure?.length));
  assert(context.some(hit => hit.id === guide[0].id));
  fs.writeFileSync(path.join(project, 'index.html'), '<button>Save</button>');
  assert(Array.isArray((await call('audit', {source: true})).groups));
  assert.equal((await call('check')).ok, true);
  assert(!fs.existsSync(path.join(project, '.holz')));
  await call('init', {});
  const empty = await call('refactor', {});
  assert.deepEqual(empty.queue, []);
  const unknown = await request('tools/call', {name:'refactor', arguments:{id:'missing',action:'adopt'}});
  assert(unknown.result?.isError || unknown.error);
  assert.deepEqual(fs.readdirSync(path.join(project,'.holz','records')), []);
});

test('interactive sessions return live URLs, stream choices, verify receipts and close on EOF',
  {skip: !playwright(process.cwd()), timeout: 90000}, async t => {
    const {home, project, child, end, call} = await client(t, true);
    fs.writeFileSync(path.join(project, 'a.html'), '<button>Amber</button>');
    fs.writeFileSync(path.join(project, 'b.html'), '<button>Blue</button>');
    const session = await call('concept', {id: 'colors', files: ['a.html','b.html']});
    const state = await (await fetch(session.url + '/api/state')).json();
    const group = state.groups[0];
    const choice = await fetch(session.url + '/api/decisions', {method: 'POST',
      headers: {Origin: session.url, 'X-Review-Token': state.token, 'Content-Type': 'application/json'},
      body: JSON.stringify({revision: state.revision, groupId: group.id, variantId: group.variants[0].id,
        scopeMode: 'concept', scope: [0], action: 'adopt', lifetime: 'once'})});
    assert.equal(choice.status, 201, await choice.text());
    let poll;
    for (let attempt = 0; attempt < 30; attempt++) {
      poll = await call('decisions', {sessionId: session.sessionId, cursor: 0});
      if (poll.cursor > 0) break;
      await delay(20);
    }
    assert.equal(poll.cursor, 1);
    assert.equal(poll.decisions[0].event, 'decision');
    assert.deepEqual((await call('decisions', {sessionId: session.sessionId, cursor: 1})).decisions, []);
    const baseline = await call('check', {decision: poll.decisions[0]});
    assert.equal(baseline.ok, true);
    assert.equal(baseline.references[0].match, true);
    fs.writeFileSync(path.join(project, 'a.html'), '<button>Changed direction</button>');
    const drift = await call('check', {decision: poll.decisions[0]});
    assert.equal(drift.ok, false);
    assert.equal(drift.references[0].match, false);
    await call('close_review', {sessionId: session.sessionId});
    await assert.rejects(fetch(session.url));
    const review = await call('review');
    assert.equal((await fetch(review.url)).status, 200);
    child.stdin.end();
    assert.equal((await end)[0], 0);
    await assert.rejects(fetch(review.url));
    assert(!fs.existsSync(path.join(project, '.holz')));
    assert(!fs.readdirSync(path.join(home, 'tmp')).some(name => name.startsWith('holz-session-')));
  });
