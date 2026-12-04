const controls = 'button, a[href], input, select, textarea, summary, [role="button"], [role="link"], [role="checkbox"], [role="switch"], [role="combobox"], [role="textbox"], [role="tab"], [tabindex]:not([tabindex="-1"])';
const toolbars = '[role="toolbar"], [data-holz-role="toolbar"], [class~="toolbar"], [class$="-toolbar"], menu, nav, header';
const bands = 'header, nav, footer, [role="tablist"], [role="toolbar"], [role="banner"], [role="navigation"], [data-holz-role="band"]';

function discover({ controls, toolbars, bands }) {
  const observations = [];
  const findings = [];
  const nested = [];
  const modal = [...document.querySelectorAll('dialog:modal')].at(-1);
  function selector(el) {
    const parts = [];
    for (let node = el; node; node = node.parentElement) {
      for (const attr of ['id', 'data-holz-key', 'data-testid']) {
        const value = node.getAttribute(attr);
        if (!value) continue;
        const key = CSS.escape(value);
        const anchor = attr === 'id' ? '#' + key : '[' + attr + '=' + key + ']';
        if (document.querySelectorAll(anchor).length === 1) return [anchor, ...parts].join(' > ');
      }
      for (const attr of ['aria-controls', 'aria-label', 'name']) {
        const value = node.getAttribute(attr);
        if (!value) continue;
        const anchor = node.localName + '[' + attr + '=' + CSS.escape(value) + ']';
        if (document.querySelectorAll(anchor).length === 1) return [anchor, ...parts].join(' > ');
      }
      const siblings = Array.from(node.parentElement?.children || [node]).filter(s => s.localName === node.localName);
      parts.unshift(CSS.escape(node.localName) + (siblings.length > 1 ? ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')' : ''));
    }
    return parts.join(' > ');
  }
  function visible(el) {
    if ((modal && !modal.contains(el)) || el.closest('[inert]')) return false;
    const { width, height } = el.getBoundingClientRect();
    return width > 0 && height > 0 && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  }
  function record(rule, nodes, measurements, passes, proposal) {
    const entry = { rule, selectors: nodes.map(selector), measurements, passes };
    observations.push(entry);
    if (!passes) findings.push({ ...entry, proposal });
  }
  // Measure the occupied content, including anonymous text and icons inside wrappers.
  // A control can have no authored padding and still have ample space from centering.
  for (const control of document.querySelectorAll('button,summary,[role="button"],[role="menuitemradio"]')) {
    if (!visible(control) || control.clientWidth===0) continue;
    const box=control.getBoundingClientRect();
    const content=[];
    let labeled=false;
    const walker=document.createTreeWalker(control,NodeFilter.SHOW_TEXT);
    for(let text=walker.nextNode();text;text=walker.nextNode()) {
      const owner=text.parentElement, value=text.textContent;
      if(!value.trim() || owner.closest('svg,[hidden],script,style') || !visible(owner)) continue;
      const range=document.createRange();
      range.setStart(text,value.length-value.trimStart().length);
      range.setEnd(text,value.trimEnd().length);
      for(const rect of range.getClientRects()) {
        if(rect.width<=1 || rect.height<=1 || rect.bottom<=box.top || rect.top>=box.bottom) continue;
        // Ignore screen-reader-only labels clipped inside the control.
        let clipped=false;
        for(let node=owner;node && node!==control;node=node.parentElement) {
          const css=getComputedStyle(node);
          if(css.clipPath!=='none' || css.clip!=='auto') { clipped=true;break; }
        }
        if(clipped) continue;
        content.push(rect); labeled=true;
      }
    }
    if (!labeled) continue;
    for(const icon of control.querySelectorAll('svg,img')) if(visible(icon)) content.push(icon.getBoundingClientRect());
    const css=getComputedStyle(control);
    if(!css.writingMode.startsWith('horizontal')) continue;
    const left=Math.min(...content.map(r=>r.left))-box.left-parseFloat(css.borderLeftWidth);
    const right=box.right-parseFloat(css.borderRightWidth)-Math.max(...content.map(r=>r.right));
    const [start,end]=css.direction==='rtl'?[right,left]:[left,right];
    record('labeled-control-inline-clearance',[control],
      {startCssPx:start,endCssPx:end,widthCssPx:box.width}, Math.min(start,end)>1,
      'Compare this control with its labeled peers. Give the label and any trailing icon breathing room inside the hit area, or document an intentional flush edge.');
  }
  for (const bar of document.querySelectorAll(toolbars)) {
    const peers = Array.from(bar.querySelectorAll(controls)).filter(el => visible(el) && el.closest(toolbars) === bar);
    if (peers.length < 2) continue;
    const radii = peers.map(el => {
      const css = getComputedStyle(el);
      return [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius];
    });
    const elements = peers.map(el => ({ tag: el.localName, role: el.getAttribute('role'), type: el.getAttribute('type') }));
    record('toolbar-radius', peers, { elements, radii }, radii.every(r => r.join() === radii[0].join()),
      'Review the corner treatment across controls in this toolbar.');
  }
  function edges(el) {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom, width: right - left, height: bottom - top };
  }
  function compareBands(first, second, axis) {
    const boxes = [edges(first), edges(second)];
    const [a, b] = boxes;
    const deltas = axis.map(edge => Math.abs(a[edge] - b[edge]));
    record('aligned-sibling-bands', [first, second], { boxes, axis, deltas },
      deltas.every(d => d <= 1), 'Align the corresponding edges of these sibling bands.');
  }
  const candidates = new Map(Array.from(document.querySelectorAll(bands)).filter(visible)
    .map(el => [el, edges(el)]).filter(([, box]) => box.width >= 2 * box.height));
  function comparableHeight(a, b) {
    return Math.max(a.height, b.height) <= 2 * Math.min(a.height, b.height);
  }
  for (const [first, a] of candidates) {
    let second = first.nextElementSibling;
    while (second && !visible(second)) second = second.nextElementSibling;
    const below = candidates.get(second);
    if (below && comparableHeight(a, below)) {
      const gap = Math.max(below.top - a.bottom, a.top - below.bottom);
      if (Math.min(a.right, below.right) > Math.max(a.left, below.left) &&
          gap >= -1 && gap <= Math.min(a.height, below.height))
        compareBands(first, second, ['left', 'right']);
    }
    // Find the next band on this visual row, regardless of wrapper depth.
    let neighbor, distance = Infinity;
    for (const [other, b] of candidates) {
      if (first === other || first.contains(other) || other.contains(first) || !comparableHeight(a, b)) continue;
      const overlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (overlap < Math.min(a.bottom - a.top, b.bottom - b.top) / 2) continue;
      const gap = b.left - a.right;
      if (gap >= -1 && gap <= Math.min(a.height, b.height) && gap < distance) {
        distance = gap;
        neighbor = other;
      }
    }
    if (neighbor) compareBands(first, neighbor, ['top', 'bottom']);
  }
  for (const child of document.querySelectorAll(controls)) {
    if (!visible(child)) continue;
    let parent = child.parentElement;
    while (parent && parent !== document.body) {
      const cursor = getComputedStyle(parent).cursor;
      if (parent.matches(controls + ', [role="treeitem"], [onclick], [draggable="true"]') ||
          (['pointer', 'grab', 'grabbing'].includes(cursor) && cursor !== getComputedStyle(parent.parentElement).cursor)) break;
      parent = parent.parentElement;
    }
    if (parent === document.body) continue;
    if (parent && visible(parent)) nested.push([selector(parent), selector(child)]);
  }
  return { observations, findings, nested };
}

function hoverPoint([parent, child, targetChild]) {
  const owner = targetChild ? child : parent;
  const box = owner.getBoundingClientRect();
  const left = Math.max(box.left, 0), right = Math.min(box.right, innerWidth);
  const top = Math.max(box.top, 0), bottom = Math.min(box.bottom, innerHeight);
  for (const y of [(top + bottom) / 2, top + 1, bottom - 1]) {
    for (const x of [(left + right) / 2, left + 1, right - 1]) {
      const hit = document.elementFromPoint(x, y);
      if (hit && owner.contains(hit) && (targetChild || !child.contains(hit))) return { x, y };
    }
  }
}

async function sampleHover([parent, child, state]) {
  // Force style resolution so newly started CSS transitions appear in getAnimations().
  const paint = el => {
    const css = getComputedStyle(el);
    return Object.fromEntries(['backgroundColor', 'backgroundImage', 'color', 'boxShadow', 'opacity',
      'outline', 'border', 'textDecoration', 'transform'].map(key => [key, css[key]]));
  };
  paint(parent);
  paint(child);
  const transitions = [...parent.getAnimations(), ...child.getAnimations()].filter(a => a instanceof CSSTransition);
  if (transitions.some(a => a.playState === 'paused' || a.effect.getComputedTiming().endTime > 1500))
    return { gap: 'Hover transition exceeds the sampling window.' };
  await Promise.allSettled(transitions.map(a => a.finished));
  if (parent.matches(parent.localName + ':hover') !== (state !== 'rest') ||
      child.matches(child.localName + ':hover') !== (state === 'childHover'))
    return { gap: 'The requested pointer state could not be verified.' };
  return { parent: paint(parent), child: paint(child) };
}

export async function measureRelationships(page) {
  const { findings, observations, nested } = await page.evaluate(discover, { controls, toolbars, bands });
  const gaps = [];
  for (const selectors of nested) {
    const rule = 'nested-interactive-hover';
    const [parent, child] = await Promise.all(selectors.map(s => page.$('css=' + s)));
    try {
      if (!parent || !child) {
        gaps.push({ rule, selectors, reason: 'Target disappeared before pointer sampling.' });
        continue;
      }
      await child.scrollIntoViewIfNeeded({ timeout: 1500 });
      const measurements = {};
      for (const state of ['rest', 'parentHover', 'childHover']) {
        const point = state === 'rest' ? { x: -1, y: -1 } :
          await page.evaluate(hoverPoint, [parent, child, state === 'childHover']);
        if (point) await page.mouse.move(point.x, point.y);
        const sample = point && await page.evaluate(sampleHover, [parent, child, state]);
        if (!sample || sample.gap) {
          gaps.push({ rule, selectors, state, reason: sample?.gap || 'No exposed pointer target.' });
          break;
        }
        measurements[state] = { ...sample, point };
      }
      if (!measurements.childHover) continue;
      const { parentHover, childHover } = measurements;
      const changed = Object.keys(childHover.child).filter(k => childHover.child[k] !== parentHover.child[k]);
      const passes = changed.some(k => childHover.child[k] !== childHover.parent[k]);
      const entry = { rule, selectors, measurements: { ...measurements, changed }, passes };
      observations.push(entry);
      if (!passes) findings.push({ ...entry, proposal: 'Give the nested control a hover treatment distinguishable from its parent.' });
    } catch (error) {
      if (page.isClosed()) throw error;
      gaps.push({ rule, selectors, reason: error.message });
    } finally {
      await Promise.all([parent?.dispose(), child?.dispose()]);
    }
  }
  return { findings, observations, gaps };
}
