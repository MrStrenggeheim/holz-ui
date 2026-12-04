import { readFile } from 'node:fs/promises';
import { inside } from '../lib/files.mjs';
import { parseSource } from './source.mjs';
import { controlInventory } from '../lib/control-inventory.mjs';
import { componentFamilies } from '../lib/component-families.mjs';
import { measurePeerEdges } from '../lib/peer-edges.mjs';
import { measureInteractionTreatments } from '../lib/interaction-treatments.mjs';
import { inspectPaintedEdges, validatePaintedEdges } from './painted-edge-audit.mjs';

function bounded(value, max, name) {
  if (!Number.isInteger(value) || value < 0 || value > max) throw new Error('Invalid ' + name);
  return value;
}

async function linksOn(page) {
  return page.evaluate(() => {
    const links = new Set();
    for (const anchor of document.links) {
      if (anchor.hasAttribute('download')) continue;
      let url;
      try { url = new URL(anchor.href); } catch { continue; }
      if (!['http:', 'https:'].includes(url.protocol) || url.origin !== location.origin || url.username || url.password) continue;
      url.hash = '';
      links.add(url.href);
      if (links.size > 64) break;
    }
    return { links: [...links].slice(0, 64), truncated: links.size > 64 };
  });
}

async function applyState(page, state, timeout) {
  for (const step of state.steps ?? []) {
    const locator = page.locator(step.selector);
    if (step.action === 'click') await locator.click({ timeout });
    else if (step.action === 'fill') await locator.fill(step.value, { timeout });
    else if (step.action === 'press') await locator.press(step.value, { timeout });
    else if (step.action === 'hover') await locator.hover({ timeout });
    else if (step.action === 'focus') await locator.focus({ timeout });
    else throw new Error('Unsupported fixture action: ' + step.action);
  }
  if (state.waitFor) await page.locator(state.waitFor).first().waitFor({ timeout });
}

export async function relationshipAudit({ targetRoot, settings, routes, htmlFiles, pw, sample, collect, saveImage, stats }) {
  const relationships = [];
  const coverage = { discoveredLinks: [], truncated: false, gaps: [] };
  const discovered = new Set();
  const limit = bounded(settings.maxDiscoveredRoutes ?? 0, 8, 'maxDiscoveredRoutes');
  const viewports = settings.viewports ?? [settings.viewport];
  const themes = settings.themes ?? ['light'];
  if (!Array.isArray(viewports) || !viewports.length || !viewports.every(v =>
    Number.isInteger(v?.width) && v.width > 0 && Number.isInteger(v.height) && v.height > 0))
    throw new Error('Expected positive viewport dimensions');
  if (!Array.isArray(themes) || !themes.length || !themes.every(t => ['light', 'dark'].includes(t)))
    throw new Error('Expected light or dark themes');
  const scope = settings.captureScope;
  if (scope && !(typeof scope.route === 'string' && typeof scope.state === 'string' &&
    Number.isInteger(scope.viewport?.width) && Number.isInteger(scope.viewport?.height) &&
    ['light', 'dark'].includes(scope.theme) && Array.isArray(scope.selectors) && scope.selectors.length &&
    scope.selectors.every(s => typeof s === 'string' && s.trim()))) throw new Error('Invalid captureScope');
  let captureAttempted = false;
  const queue = [...routes];
  for (const route of routes) {
    if (route.paintedEdges !== undefined) validatePaintedEdges(route.paintedEdges);
  }
  if ((settings.baseURL || routes.length) && !settings.sourceOnly) {
    const url = new URL(settings.baseURL || new URL(routes[0].url).origin);
    if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Expected HTTP landing route');
    if (!routes.some(route => route.url === url.href)) queue.unshift({ url: url.href });
  }
  const initial = new Set(queue.map(route => route.url));
  const scheduled = new Set(initial);
  if (!queue.length || settings.includeStatic === true) {
    for (const file of htmlFiles) queue.push({ file });
  }
  const initialQueueSize = queue.length;
  if (!queue.length) coverage.gaps.push('No live routes or static HTML fixtures');
  for (const route of queue) {
    if (settings.captureOnly && captureAttempted) break;
    const location = route.file ?? route.url;
    let source;
    let sourceError;
    if (route.file && pw) {
      try { source = await parseSource(await readFile(inside(targetRoot, route.file))); }
      catch (error) { sourceError = error; }
    }
    const states = [{ name: route.state ?? 'default' }, ...(route.states ?? [])];
    if (new Set(states.map(s => s.name)).size !== states.length) throw new Error('Duplicate fixture state');
    for (const state of states) {
      if (state.minWidth !== undefined && (!Number.isInteger(state.minWidth) || state.minWidth < 0))
        throw new Error('Expected state.minWidth to be a nonnegative integer in CSS pixels');
    }
    for (const state of states) for (const viewport of viewports) for (const theme of themes) {
      if (viewport.width < (state.minWidth ?? 0)) continue;
      if (settings.captureOnly && scope && (captureAttempted || scope.state !== state.name || scope.theme !== theme ||
          scope.viewport.width !== viewport.width || scope.viewport.height !== viewport.height)) continue;
      if (!state?.name || typeof state.name !== 'string') throw new Error('Expected a named fixture state');
      const entry = { route: location, state: state.name, viewport, theme, findings: [], observations: [], gaps: [] };
      relationships.push(entry);
      const baseline = state === states[0] && viewport === viewports[0] && theme === themes[0];
      try {
        if (!pw) throw new Error('Relationship measurements require Playwright and Chromium');
        if (sourceError) throw sourceError;
        const fixture = {file: route.file, source, route,
          settings: { ...settings, screenshots: false, viewport, theme, readResponses: state.readResponses }};
        const result = await sample({ ...fixture, collectRows: baseline,
          onRoute: final => { entry.route = final; scheduled.add(final); },
          inspect: async page => {
            await applyState(page, state, settings.timeout);
            if (!settings.captureOnly) entry.families = await page.evaluate(componentFamilies);
            if (baseline && initial.has(location)) {
              const { links, truncated } = await linksOn(page);
              coverage.truncated ||= truncated;
              for (const link of links) {
                discovered.add(link);
                if (!scheduled.has(link) && queue.length - initialQueueSize < limit) {
                  scheduled.add(link);
                  queue.push({ url: link });
                }
              }
            }
            if (scope && !captureAttempted && scope.route === entry.route && scope.state === state.name &&
                scope.viewport.width === viewport.width && scope.viewport.height === viewport.height && scope.theme === theme) {
              captureAttempted = true;
              try {
                for (const selector of scope.selectors) {
                  if (!await page.locator(selector).isVisible()) throw new Error('Capture selector unavailable: ' + selector);
                }
                if(scope.rule==='nested-interactive-hover') await page.locator(scope.selectors[1]).hover({timeout:settings.timeout});
                entry.image = await saveImage(await page.screenshot({ fullPage: false, animations: 'disabled', timeout: settings.timeout }));
              } catch (error) { coverage.gaps.push(error.message); }
            }
            if (settings.captureOnly) return;
            try {
              const peers = await measurePeerEdges(page);
              for (const group of ['observations','findings','gaps']) entry[group].push(...peers[group]);
            } catch (error) { entry.gaps.push({reason:'Peer edge measurement failed: ' + error.message}); }
            if (route.paintedEdges?.length) {
              await inspectPaintedEdges(entry, page, route.paintedEdges, async measure => {
                let evidence;
                const replay = await sample({...fixture, deviceScaleFactor: 2, collectRows: false,
                  onRoute: final => {
                    if (final !== entry.route) throw new Error('Replay reached a different route: ' + final);
                  },
                  inspect: async fresh => {
                    await applyState(fresh, state, settings.timeout);
                    evidence = await measure(fresh);
                  }});
                entry.gaps.push(...replay.warnings.map(reason => ({reason})));
                return evidence;
              });
            }
            const { measureRelationships } = await import('../lib/relationships.mjs');
            const measurements = await measureRelationships(page);
            for (const group of ['observations', 'findings', 'gaps']) entry[group].push(...measurements[group]);
            await page.mouse.move(-1,-1);
            const inventory=await controlInventory(page);
            entry.controls=inventory.controls;
            entry.focusGaps=inventory.gaps;
            try {
              const treatments = await measureInteractionTreatments(page);
              for (const group of ['observations','findings','gaps']) entry[group].push(...treatments[group]);
            } catch (error) { entry.gaps.push({rule:'shared-interaction-treatment',reason:error.message}); }
          } });
        entry.gaps.push(...result.warnings.map(reason => ({ reason })));
        collect(result);
        if (baseline && route.file) stats.misses++;
        if (baseline && !route.file) stats.routes++;
      } catch (error) { entry.gaps.push({ reason: error.message }); }
    }
  }
  coverage.discoveredLinks = [...discovered];
  if (scope && !captureAttempted) coverage.gaps.push('Capture scope did not match a measured state');
  return { relationships, coverage };
}
