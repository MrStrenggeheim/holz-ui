import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';

const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
const cli = fileURLToPath(new URL('../bin/holz.mjs', import.meta.url));
const string = {type: 'string', minLength: 1};
const bool = {type: 'boolean'};
const routes = {type: 'array', items: string, minItems: 1};
const limit = {type: 'integer', minimum: 1};
const root = {type: 'string', description: 'Project directory (defaults to server working directory).'};
function tool(name, description, properties, required = []) {
  return {name, description, inputSchema: {type: 'object', properties, required, additionalProperties: false}};
}
const tools = [
  tool('guide', 'Find design methods and guidance for a task.', {root, task: string, limit}, ['task']),
  tool('context', 'Retrieve project guidance for a task.', {root, task: string, limit}, ['task']),
  tool('audit', 'Find comparable UI treatments.', {root, all: bool, render: bool, source: bool, routes}),
  tool('init', 'Initialize project design memory and measure the landing and populated routes.', {root, routes, evidence: bool}),
  tool('refactor', 'Review measured relationships. Record an explicit owner choice for a single candidate.', {root, routes, id: string, action: string, reason: string, capture: string, evidence: bool}),
  tool('review', 'Start an interactive review. Show the URL to the user.', {root, routes}),
  tool('concept', 'Compare rendered candidates. Paths are relative to the project directory.', {
    root, id: string, viewport: string, files: {type: 'array', items: string, minItems: 2, maxItems: 3}
  }, ['id', 'files']),
  tool('decisions', 'Poll decisions after a cursor from a review or concept session.', {
    sessionId: string, cursor: {type: 'integer', minimum: 0}
  }, ['sessionId']),
  tool('close_review', 'Stop a review or concept server and release its session.', {sessionId: string}, ['sessionId']),
  tool('check', 'Verify project records, changes, visual evidence, accessibility or journeys.', {
    root, changed: bool, visual: bool, a11y: bool, run: bool, routes,
    decision: {type: 'object', description: 'An adopted decision record or receipt returned by decisions.'}
  })
];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function matches(value, schema) {
  switch (schema.type) {
    case 'string': return typeof value === 'string' && value.length >= (schema.minLength || 0);
    case 'boolean': return typeof value === 'boolean';
    case 'integer': return Number.isSafeInteger(value) && value >= schema.minimum;
    case 'object': return record(value);
    case 'array': return Array.isArray(value) && value.length >= schema.minItems && value.length <= (schema.maxItems ?? Infinity)
      && value.every(item => matches(item, schema.items));
  }
}
function rpcError(code, message) {
  return Object.assign(new Error(message), {rpcCode: code});
}
function argumentsFor(params) {
  const schema = tools.find(item => item.name === params?.name)?.inputSchema;
  if (!schema) throw rpcError(-32602, 'Unknown tool');
  const args = params.arguments === undefined ? {} : params.arguments;
  if (!record(args) || schema.required.some(key => !Object.hasOwn(args, key))
      || Object.entries(args).some(([key, value]) => !Object.hasOwn(schema.properties, key) || !matches(value, schema.properties[key]))) {
    throw rpcError(-32602, 'Invalid arguments for ' + params.name);
  }
  return args;
}

function argv(name, args, directory) {
  const flags = ['all', 'render', 'source', 'changed', 'visual', 'a11y', 'run', 'evidence'].filter(key => args[key]).map(key => '--' + key);
  if (args.decision) flags.push('--decision', '-');
  for (const route of args.routes || []) flags.push('--route', route);
  if (args.limit) flags.push('--limit', String(args.limit));
  if (args.capture) flags.push('--capture',args.capture);
  if (args.reason) flags.push("--reason",args.reason);
  if (args.viewport) flags.push('--viewport',args.viewport);
  if (name==='refactor' && Boolean(args.id)!==Boolean(args.action)) throw Error('A decision needs both an ID and an action.');
  const positionals = name === 'concept' ? [args.id, ...args.files] : name==='refactor' && args.id ? [args.id,args.action] : args.task ? [args.task] : [];
  return [cli, name, '--root', directory, ...flags, '--', ...positionals];
}

export async function runMcp({root = process.cwd(), input = process.stdin, output = process.stdout} = {}) {
  const children = new Set();
  const sessions = new Map();
  const reader = createInterface({input, crlfDelay: Infinity});
  let phase = 'new';
  let stopping = false;

  function launch(name, args) {
    const directory = path.resolve(root, args.root || '.');
    const child = spawn(process.execPath, argv(name, args, directory), {
      cwd: directory, stdio: [args.decision ? 'pipe' : 'ignore', 'pipe', 'pipe'], detached: process.platform !== 'win32'
    });
    if (child.stdin) {
      child.stdin.on('error', error => { if (error.code !== 'EPIPE') child.emit('error', error); });
      child.stdin.end(JSON.stringify(args.decision));
    }
    children.add(child);
    child.once('close', () => children.delete(child));
    return child;
  }
  function signal(child, signalName) {
    try {
      if (process.platform === 'win32') child.kill(signalName);
      else process.kill(-child.pid, signalName);
    } catch (error) {
      if (error.code !== 'ESRCH') throw error;
    }
  }
  function kill(child) {
    if (!children.has(child) || !child.pid || child.killed) return;
    signal(child, 'SIGTERM');
    const timer = setTimeout(() => signal(child, 'SIGKILL'), 2000);
    child.once('close', () => clearTimeout(timer));
  }
  async function execute(name, args) {
    if (name === 'decisions' || name === 'close_review') {
      const session = sessions.get(args.sessionId);
      if (!session) throw Error('Unknown review session');
      if (name === 'close_review') {
        kill(session.child);
        await session.closed;
        sessions.delete(args.sessionId);
        return {closed: true};
      }
      const cursor = args.cursor || 0;
      if (cursor > session.decisions.length) throw Error('Cursor exceeds decision count');
      return {decisions: session.decisions.slice(cursor), cursor: session.decisions.length,
        status: session.status, ...(session.error && {error: session.error})};
    }
    const child = launch(name, args);
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr = (stderr + chunk).slice(-8192); });
    if (name === 'review' || name === 'concept') {
      const id = randomUUID();
      const session = {child, decisions: [], status: 'starting', closed: new Promise(resolve => child.once('close', resolve))};
      return new Promise((resolve, reject) => {
        const fail = error => {
          session.status = 'failed';
          session.error = error.message;
          kill(child);
          reject(error);
        };
        const timer = setTimeout(() => fail(Error('Timed out waiting for review URL')), 120000);
        child.once('error', fail);
        createInterface({input: child.stdout, crlfDelay: Infinity}).on('line', line => {
          try {
            if (session.status === 'starting') {
              const url = new URL(line);
              if (url.protocol !== 'http:' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw Error('Expected loopback review URL');
              clearTimeout(timer);
              session.status = 'open';
              sessions.set(id, session);
              resolve({sessionId: id, url: line, cursor: 0});
            } else if (session.status === 'open' && line.trim()) {
              session.decisions.push(JSON.parse(line));
            }
          } catch (error) { fail(error); }
        });
        child.once('close', code => {
          clearTimeout(timer);
          if (session.status === 'failed') return;
          if (code !== 0 || session.status === 'starting') fail(Error(stderr.trim() || 'Review stopped before completion'));
          else session.status = 'closed';
        });
      });
    }
    return new Promise((resolve, reject) => {
      let stdout = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
      child.once('error', reject);
      child.once('close', code => {
        if (code === 0) return resolve(stdout.trimEnd());
        if (name === 'check' && code === 1 && stdout.trim()) return resolve(stdout.trimEnd());
        reject(Error(stderr.trim() || name + ' exited with ' + code));
      });
    });
  }

  async function dispatch(request) {
    const {method, params} = request;
    if (method === 'ping') return {};
    if (method === 'initialize') {
      if (phase !== 'new') throw rpcError(-32600, 'Already initialized');
      if (typeof params?.protocolVersion !== 'string' || !record(params.capabilities) || !record(params.clientInfo)) {
        throw rpcError(-32602, 'Invalid initialization parameters');
      }
      phase = 'negotiated';
      const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
      const protocolVersion = versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0];
      return {protocolVersion, capabilities: {tools: {}}, serverInfo: {name: 'holz-ui', version}};
    }
    if (phase !== 'ready') throw rpcError(-32002, 'Initialize the server first');
    if (method === 'tools/list') return {tools};
    if (method !== 'tools/call') throw rpcError(-32601, 'Method not found');
    const args = argumentsFor(params);
    try {
      const result = await execute(params.name, args);
      return {content: [{type: 'text', text: typeof result === 'string' ? result : JSON.stringify(result)}]};
    } catch (error) {
      return {isError: true, content: [{type: 'text', text: error.message}]};
    }
  }
  function send(response) {
    if (!stopping) output.write(JSON.stringify({jsonrpc: '2.0', ...response}) + '\n');
  }
  async function receive(line) {
    let id = null;
    try {
      let request;
      try { request = JSON.parse(line); } catch { throw rpcError(-32700, 'Parse error'); }
      if (!record(request) || request.jsonrpc !== '2.0' || typeof request.method !== 'string') throw rpcError(-32600, 'Invalid request');
      if (!Object.hasOwn(request, 'id')) {
        if (request.method === 'notifications/initialized' && phase === 'negotiated') phase = 'ready';
        return;
      }
      if (typeof request.id !== 'string' && !Number.isSafeInteger(request.id)) throw rpcError(-32600, 'Invalid request ID');
      id = request.id;
      send({id, result: await dispatch(request)});
    } catch (error) {
      send({id, error: {code: error.rpcCode || -32603, message: error.message}});
    }
  }
  const stop = () => { reader.close(); input.pause(); };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    await new Promise(resolve => {
      reader.once('close', resolve);
      reader.on('line', receive);
    });
  } finally {
    stopping = true;
    const closed = [...children].map(child => new Promise(resolve => {
      child.once('close', resolve);
      kill(child);
    }));
    await Promise.all(closed);
    process.removeListener('SIGINT', stop);
    process.removeListener('SIGTERM', stop);
  }
}

export function serveMcp(root = process.cwd()) { return runMcp({root}); }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await runMcp();

