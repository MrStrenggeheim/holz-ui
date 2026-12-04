import {createHash} from 'node:crypto';
import {list, put} from './store.mjs';

const actions = ['adopt', 'exception', 'defer'];
const named = value => typeof value === 'string' && value.trim().length > 0;
const dimension = value => Number.isInteger(value) && value > 0;

function scopeFor(sample, item) {
  const {route, state = 'default', theme = 'light', viewport} = sample;
  const {rule, selectors} = item;
  if (![route, state, theme, rule].every(named) || !dimension(viewport?.width) ||
      !dimension(viewport?.height) || !Array.isArray(selectors) ||
      !selectors.length || !selectors.every(named)) throw new TypeError('Incomplete relationship scope');
  return {route, state, viewport: {width: viewport.width, height: viewport.height}, theme,
    rule, selectors: ['nested-interactive-hover','painted-edge-continuity'].includes(rule) ? [...selectors] : [...selectors].sort()};
}

function scopeId(scope) {
  return 'relationship-' + createHash('sha256').update(JSON.stringify(scope)).digest('hex');
}

function measured(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean' || named(value)) return true;
  if (!value || typeof value !== 'object') return false;
  const fields = Object.values(value);
  return fields.some(measured);
}

// Findings enumerate proposed fixes. Only a fresh measurement of the same
// relationship without a finding can fulfill an adopted fix.
export function reviewQueue(root, auditResult) {
  const candidates = new Map();
  const observed = new Map();
  const failures = new Map();
  const incomplete = new Set();
  const samples = auditResult.relationships ?? [];
  for (const sample of samples) {
    for (const finding of sample.findings ?? []) {
      const scope = scopeFor(sample, finding);
      const id = scopeId(scope);
      candidates.set(id, {...finding, id, scope});
    }
    for (const observation of sample.observations ?? []) {
      const scope = scopeFor(sample, observation);
      const id = scopeId(scope);
      const gap = sample.gaps?.some(gap => gap?.rule === scope.rule &&
        (!gap.selectors?.length || scopeId(scopeFor(sample, gap)) === id));
      observed.set(id, observation);
      if (gap || !measured(observation.measurements)) incomplete.add(id);
      else if (observation.passes === false) failures.set(id, observation);
    }
  }
  const decisions = [];
  const coverage = {samples: samples.length, candidates: candidates.size, fulfilled: 0, violated: 0, unverified: 0};
  for (const record of root ? list(root) : []) {
    if (record.type !== 'rule' || record.scopeMode !== 'relationship') continue;
    const {id, action, scope} = record;
    const finding = candidates.get(id);
    const current = finding ?? failures.get(id) ?? observed.get(id);
    let status = action;
    if (action === 'adopt') {
      if ((finding || failures.has(id)) && measured(current.measurements)) status = 'violated';
      else if (!finding && observed.has(id) && !incomplete.has(id)) status = 'fulfilled';
      else status = 'unverified';
      coverage[status]++;
    }
    decisions.push({id, action, scope, scopeMode: record.scopeMode, status, proposal: record.proposal, rationale: record.rationale,
      recordedMeasurements: record.measurements, recordedSelectors: record.selectors,
      currentMeasurements: current?.measurements ?? null, currentSelectors: current?.selectors ?? null});
    if (finding) Object.assign(finding, {action, status});
  }
  const priority = item => item.action === 'exception' ? 2 : item.rule === 'nested-interactive-hover' ? 0 : 1;
  const queue = [...candidates.values()].sort((a, b) => priority(a) - priority(b) || a.id.localeCompare(b.id));
  return {coverage, queue, decisions};
}

export function decide(root, auditResult, id, action, rationale) {
  if (!root) throw new TypeError('A project root is required to save a decision');
  if (!actions.includes(action)) throw new TypeError('Expected adopt, exception, or defer');
  const {queue} = reviewQueue(root, auditResult);
  const candidate = queue.find(item => item.id === id);
  if (!candidate) throw new Error('Unknown relationship candidate');
  const existing = list(root).find(record => record.id === id);
  if (existing && (existing.type !== 'rule' || existing.scopeMode !== 'relationship'))
    throw new Error('Relationship candidate id already belongs to another record');
  if (rationale !== undefined && (!named(rationale) || rationale.length>2048))
    throw new TypeError('Supply a short decision rationale.');
  if (existing?.action === action) {
    if (rationale === undefined || existing.rationale === rationale) return existing;
    return put(root,{...existing,rationale});
  }
  return put(root, {id, type: 'rule', scopeMode: 'relationship', action, scope: candidate.scope,
    title: 'Relationship: ' + candidate.scope.rule, proposal: candidate.proposal,
    measurements: candidate.measurements, selectors: candidate.selectors, rationale, createdAt: new Date().toISOString()});
}
