const rule = 'painted-edge-continuity';
const groups = ['observations', 'findings', 'gaps'];
const key = item => JSON.stringify(item.selectors);

export function validatePaintedEdges(pairs) {
  if (!Array.isArray(pairs) || !pairs.every(pair => Array.isArray(pair) && pair.length === 2 &&
      pair.every(s => typeof s === 'string' && s.trim()) && pair[0] !== pair[1]) ||
      new Set(pairs.map(pair => JSON.stringify(pair))).size !== pairs.length)
    throw new TypeError('Expected paintedEdges to contain unique [leftSelector, rightSelector] pairs.');
}

export async function inspectPaintedEdges(entry, page, pairs, replay) {
  const {measurePaintedEdges} = await import('../lib/painted-edges.mjs');
  let first;
  try { first = await measurePaintedEdges(page, pairs); }
  catch (error) {
    entry.gaps.push(...pairs.map(selectors => ({rule, selectors, reason: error.message})));
    return;
  }
  const pending = first.observations.filter(item => item.needsConfirmation);
  const pendingKeys = new Set(pending.map(key));
  for (const group of groups)
    entry[group].push(...first[group].filter(item => !pendingKeys.has(key(item))));
  if (!pending.length) return;

  const subset = pending.map(item => item.selectors);
  let second;
  try { second = await replay(fresh => measurePaintedEdges(fresh, subset)); }
  catch (error) {
    entry.gaps.push(...subset.map(selectors => ({rule, selectors, reason: '2× replay failed: ' + error.message})));
    return;
  }
  for (const initial of pending) {
    const id = key(initial);
    const observation = second.observations.find(item => key(item) === id);
    const finding = second.findings.find(item => key(item) === id);
    const gap = second.gaps.find(item => key(item) === id);
    const measurements = {...observation?.measurements, initial: initial.measurements};
    const delta = initial.measurements.offsetCssPx ? 'offsetCssPx' : 'thicknessDeltaCssPx';
    const confirmedAlignment = initial.status === 'aligned' && observation?.passes === true && !finding;
    const confirmedDifference = initial.status !== 'aligned' && finding &&
      Math.sign(initial.measurements[delta]) === Math.sign(measurements[delta]);
    if (gap || !observation || observation.needsConfirmation || measurements.deviceScaleFactor !== 2 ||
        !(confirmedAlignment || confirmedDifference)) {
      entry.gaps.push({rule, selectors: initial.selectors, measurements,
        reason: gap?.reason ?? 'The independent 2× render did not confirm the initial seam measurement.'});
    } else {
      entry.observations.push({...observation, measurements});
      if (finding) entry.findings.push({...finding, measurements});
    }
  }
}
