const rule = 'shared-interaction-treatment';

// A named purpose and part can identify the same job in unrelated components.
// A focusable or drag-resizable separator supplies both without annotations.
function discover() {
  function selector(el) {
    const path = [];
    for (let node = el; node; node = node.parentElement) {
      for (const attr of ['id','data-holz-key','data-testid','aria-label']) {
        const value = node.getAttribute(attr);
        if (!value) continue;
        const key = `[${attr}=${CSS.escape(value)}]`;
        if (document.querySelectorAll(key).length === 1) return [key,...path].join(' > ');
      }
      const peers = [...node.parentElement?.children ?? [node]].filter(n => n.localName === node.localName);
      path.unshift(node.localName + (peers.length > 1 ? `:nth-of-type(${peers.indexOf(node)+1})` : ''));
    }
    return path.join(' > ');
  }
  const members = [];
  const scope = document.querySelector('dialog:modal') ?? document;
  for (const el of scope.querySelectorAll('[role="separator"],[data-holz-part]')) {
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height || !el.checkVisibility({visibilityProperty:true}) || el.closest('[inert]')) continue;
    let purpose = el.closest('[data-holz-purpose]')?.dataset.holzPurpose;
    let part = el.dataset.holzPart;
    if (!purpose || !part) {
      if (el.getAttribute('role') !== 'separator' || !(el.tabIndex >= 0 || el.hasAttribute('aria-valuenow') ||
          getComputedStyle(el).cursor.endsWith('-resize'))) continue;
      purpose = 'resize'; part = 'divider';
    }
    const vertical = el.hasAttribute('aria-orientation') ? el.getAttribute('aria-orientation') === 'vertical' : rect.height > rect.width;
    members.push({selector:selector(el), purpose, part, orientation:vertical ? 'vertical' : 'horizontal',
      hitWidth:vertical ? rect.width : rect.height});
  }
  return {members, media:{reducedMotion:matchMedia('(prefers-reduced-motion: reduce)').matches,
    forcedColors:matchMedia('(forced-colors: active)').matches, hover:matchMedia('(hover: hover)').matches}};
}

// Read simple solid paint from the host, a child, or generated content.
// Retain the layers separately so a persistent baseline can come from another owner.
function readPaint(member) {
  const el = document.querySelector(member.selector);
  if (!el) throw new Error('Control disappeared during measurement');
  const vertical = member.orientation === 'vertical';
  const rect = el.getBoundingClientRect();
  const x = Math.floor(rect.x + rect.width/2), y = Math.floor(rect.y + rect.height/2);
  if (!el.contains(document.elementFromPoint(x,y))) throw new Error('Control center clipped or covered');
  if (el.matches(':disabled,[aria-disabled="true"],:focus-visible')) throw new Error('Disabled or keyboard-focus variant');
  const ctx = document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  function color(value, opacity) {
    ctx.clearRect(0,0,1,1); ctx.globalAlpha = opacity; ctx.fillStyle = value; ctx.fillRect(0,0,1,1);
    return [...ctx.getImageData(0,0,1,1).data];
  }
  const layers = [];
  for (const node of [el,...el.querySelectorAll('*')]) {
    if (!node.checkVisibility({visibilityProperty:true})) continue;
    let opacity = 1;
    for (let parent = node; parent; parent = parent.parentElement) opacity *= Number(getComputedStyle(parent).opacity);
    for (const pseudo of ['', '::before','::after']) {
      const css = getComputedStyle(node,pseudo || null);
      if (pseudo && ['none','normal'].includes(css.content) || css.display === 'none' || css.visibility !== 'visible') continue;
      if (css.backgroundImage !== 'none' || css.boxShadow !== 'none' || css.filter !== 'none') throw new Error('Layered or filtered paint');
      const alpha = opacity * (pseudo ? Number(css.opacity) : 1);
      function layer(property,width) {
        const rgba = color(css.getPropertyValue(property),1);
        if (!rgba[3]) return;
        if (!Number.isFinite(width) || width <= 0) throw new Error('Unresolved stroke thickness');
        layers.push({primitive:node.localName+pseudo, property, width, rgba:color(css.getPropertyValue(property),alpha),
          sourceColor:rgba.join(','), opacity:alpha, transition:{property:css.transitionProperty, duration:css.transitionDuration,
            delay:css.transitionDelay, easing:css.transitionTimingFunction}});
      }
      layer('background-color',pseudo ? parseFloat(css[vertical ? 'width' : 'height']) : node.getBoundingClientRect()[vertical ? 'width' : 'height']);
      for (const side of vertical ? ['left','right'] : ['top','bottom']) {
        if (parseFloat(css.getPropertyValue(`border-${side}-width`))) layer(`border-${side}-color`,parseFloat(css.getPropertyValue(`border-${side}-width`)));
      }
    }
  }
  return layers;
}

function overlay(rest,active) {
  const keys = new Set([...rest,...active].map(s => s.primitive+' '+s.property));
  const empty = {width:0,rgba:[0,0,0,0],opacity:0};
  const pairs = [...keys].map(key => [rest,active].map(list => {
    const matches = list.filter(s => s.primitive+' '+s.property === key);
    if (matches.length > 1) throw new Error('Ambiguous painted children');
    return matches[0] ?? empty;
  }));
  const changed = pairs.filter(([a,b]) => a.width !== b.width || a.rgba.join() !== b.rgba.join());
  if (changed.length === 1) return changed[0];
  if (pairs.length === 1) return pairs[0];
  throw new Error('Cannot isolate a single interaction overlay');
}

function timing(state, changed) {
  if (!state.transition) return [];
  const split = value => value.split(/,\s*(?![^()]*\))/);
  const {property,duration,delay,easing} = state.transition;
  const properties = split(property);
  return changed.flatMap(([key,css]) => {
    const i = properties.findLastIndex(p => p === 'all' || p === css || (p === 'background' && css === 'background-color'));
    if (i < 0) return [];
    const at = value => { const list = split(value); return list[i % list.length]; };
    const seconds = value => parseFloat(value) * (value.endsWith('ms') ? .001 : 1);
    const time = seconds(at(duration)), wait = seconds(at(delay));
    return time || wait ? [{key,duration:time,delay:wait,easing:at(easing)}] : [];
  });
}

async function settle(page, selector) {
  await page.evaluate(async selector => {
    const el = document.querySelector(selector);
    el.getBoundingClientRect(); // Flush style before collecting generated-element transitions.
    const active = el.getAnimations({subtree:true});
    if (active.some(a => a.playState === 'paused' || a.effect.getComputedTiming().endTime > 1500))
      throw new Error('Paint did not settle within the measurement window');
    await Promise.all(active.map(a => a.finished));
  },selector);
}

// Sample three cross-sections in both rendered states. Two must agree so
// an intersecting pane edge does not stand in for the divider baseline.
async function profile(page,member) {
  const clip = await page.locator(member.selector).evaluate(el => {
    const r = el.getBoundingClientRect();
    const left = Math.max(0,Math.floor(r.left)-2), top = Math.max(0,Math.floor(r.top)-2);
    const right = Math.min(innerWidth,Math.ceil(r.right)+2), bottom = Math.min(innerHeight,Math.ceil(r.bottom)+2);
    return {x:left,y:top,width:right-left,height:bottom-top};
  });
  const png = await page.screenshot({clip,scale:'device',timeout:2000});
  return page.evaluate(async ({data,vertical}) => {
    const image = await createImageBitmap(new Blob([Uint8Array.from(atob(data),c => c.charCodeAt(0))],{type:'image/png'}));
    const ctx = new OffscreenCanvas(image.width,image.height).getContext('2d');
    ctx.drawImage(image,0,0);
    const profiles = [.22,.53,.81].map(fraction => {
      const pixels = ctx.getImageData(vertical ? 0 : Math.floor(image.width*fraction),
        vertical ? Math.floor(image.height*fraction) : 0,vertical ? image.width : 1,vertical ? 1 : image.height).data;
      const colors = [];
      for (let i=0;i<pixels.length;i+=4) colors.push([...pixels.slice(i,i+3)]);
      return colors;
    });
    image.close();
    return profiles;
  },{data:png.toString('base64'),vertical:member.orientation === 'vertical'});
}

// Find a contiguous idle line under the interaction. Adjacent pane surfaces
// may differ. An unrelated parallel border outside the overlay is incidental.
function baseline(idle,hover,scale) {
  if (idle.length !== hover.length) throw new Error('Control geometry changed under hover');
  const runs = [];
  for (const [i,rgb] of idle.entries()) {
    const color = rgb.join(',');
    if (runs.at(-1)?.color === color) runs.at(-1).end = i+1;
    else runs.push({color,start:i,end:i+1});
  }
  const changed = idle.map((c,i) => c.join() !== hover[i].join());
  const lines = runs.slice(1,-1).filter(run => run.color !== runs[0].color && run.color !== runs.at(-1).color &&
    (changed.some(Boolean) ? changed.slice(run.start,run.end).some(Boolean) : run.start <= idle.length/2 && run.end >= idle.length/2));
  if (lines.length > 1) return null;
  const line = lines[0];
  if (!line) return {width:0};
  return {width:(line.end-line.start)/scale,color:line.color,
    change:hoverChange(idle.slice(line.start,line.end),hover.slice(line.start,line.end))};
}

function hoverChange(idle,hover) {
  if (idle.length !== hover.length) return {geometryChanged:true};
  const luminance = rgb => rgb.reduce((sum,v,i) => {
    const c = v/255;
    return sum + [0.2126,0.7152,0.0722][i]*(c <= .04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
  },0);
  let best = {distance:-1};
  for (const [i,rgb] of idle.entries()) {
    const distance = Math.hypot(...rgb.map((v,k) => v-hover[i][k]));
    if (distance <= best.distance) continue;
    const a = luminance(rgb), b = luminance(hover[i]);
    best = {idle:rgb,hover:hover[i],distance,contrast:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)};
  }
  return best;
}

export async function measureInteractionTreatments(page) {
  const result = {observations:[],findings:[],gaps:[]};
  const {members,media} = await page.evaluate(discover);
  const groups = Map.groupBy(members,m => JSON.stringify([m.purpose,m.part]));
  const peers = [...groups.values()].filter(g => g.length > 1);
  if (!peers.length) return result;
  // Chromium's CSS inspection override exercises CSS hover without dispatching
  // pointer handlers, scrolling the fixture, or moving its existing pointer.
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('DOM.enable'); await session.send('CSS.enable');
    const {root} = await session.send('DOM.getDocument');
    for (const group of peers) {
      const measured = [];
      for (const member of group) {
        try {
          if (!media.hover) throw new Error('Device has no hover input');
          if (await page.locator(member.selector).evaluate(el => el.matches(':hover'))) throw new Error('Fixture already hovering control');
          await settle(page,member.selector);
          const rest = await page.evaluate(readPaint,member);
          const idleProfile = await profile(page,member);
          const {nodeId} = await session.send('DOM.querySelector',{nodeId:root.nodeId,selector:member.selector});
          let active, hoverProfile;
          try {
            await session.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:['hover']});
            await settle(page,member.selector);
            active = await page.evaluate(readPaint,member);
            hoverProfile = await profile(page,member);
          } finally {
            await session.send('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
            await settle(page,member.selector);
          }
          const [idle,hover] = overlay(rest,active);
          const scale = await page.evaluate(() => devicePixelRatio);
          const strokes = idleProfile.map((line,i) => baseline(line,hoverProfile[i],scale));
          const index = strokes.findIndex(stroke => stroke && strokes.filter(s =>
            s?.width === stroke.width && s.color === stroke.color).length >= 2);
          if (index < 0) throw new Error('No consistent rendered idle stroke across the control');
          const idleStroke = strokes[index];
          const pixels = idleProfile[index], hovered = hoverProfile[index];
          const changedWidth = pixels.filter((color,i) => color.join() !== hovered[i].join()).length/scale;
          const paintedChange = idleStroke.change ?? hoverChange(pixels,hovered);
          const changed = [];
          if (idle.opacity !== hover.opacity) changed.push(['opacity','opacity']);
          if (idle.sourceColor !== hover.sourceColor) changed.push(['color',hover.property]);
          if (idle.width !== hover.width) changed.push(['width',member.orientation === 'vertical' ? 'width' : 'height']);
          measured.push({...member,idle,hover,idleStroke,paintedChange,changedWidth,enter:timing(hover,changed),leave:timing(idle,changed)});
        } catch (error) { measured.push({...member,reason:error.message}); }
      }
      for (let i=0;i<measured.length;i++) for (const right of measured.slice(i+1)) {
        const left = measured[i];
        const selectors = [left.selector,right.selector];
        const measurements = {purpose:left.purpose,part:left.part,media,sides:[left,right]};
        if (left.reason || right.reason) {
          result.gaps.push({rule,selectors,measurements,reason:[left.reason,right.reason].filter(Boolean).join(' / ')});
          continue;
        }
        const dimensions = m => ({idleWidth:m.idleStroke.width,hoverWidth:m.hover.rgba[3] ? m.hover.width : 0,
          idleColor:m.idleStroke.color, hoverColor:m.hover.rgba,enter:m.enter,leave:m.leave,
          paintedChange:m.idleStroke.width ? m.paintedChange.hover : m.paintedChange.distance > 0,
          changedWidth:m.changedWidth});
        const a = dimensions(left), b = dimensions(right);
        const differences = Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
        const observation = {rule,selectors,measurements:{...measurements,differences},passes:!differences.length};
        result.observations.push(observation);
        if (differences.length) result.findings.push({...observation,proposal:`Review shared ${left.purpose} ${left.part} treatment (${differences.join(', ')}).`});
      }
    }
  } finally { await session.detach(); }
  return result;
}
