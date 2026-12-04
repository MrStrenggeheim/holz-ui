// Discover the actual painted targets in the fixture, without scrolling or changing focus.
function locatePeers() {
  const declared = '[data-component],[data-holz-role]';
  const semantic = 'nav,[role="tablist"],[role="toolbar"],.tabs';
  const strips = declared + ',' + semantic;
  const selected = '[aria-selected="true"],[aria-current]:not([aria-current="false"]),.selected,.active';
  const visible = el => {
    const box = el.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.right > 0 &&
      box.top < innerHeight && box.left < innerWidth &&
      el.checkVisibility({visibilityProperty:true, opacityProperty:true});
  };
  function selector(el) {
    const parts = [];
    for (let node = el; node; node = node.parentElement) {
      for (const attr of ['id','data-holz-key','data-testid','aria-label']) {
        const value = node.getAttribute(attr);
        if (!value) continue;
        const key = CSS.escape(value);
        const anchor = attr === 'id' ? '#' + key : node.localName + '[' + attr + '=' + key + ']';
        if (document.querySelectorAll(anchor).length === 1) return [anchor,...parts].join(' > ');
      }
      const siblings = [...node.parentElement?.children ?? [node]].filter(s => s.localName === node.localName);
      parts.unshift(CSS.escape(node.localName) + (siblings.length > 1 ? ':nth-of-type(' + (siblings.indexOf(node)+1) + ')' : ''));
    }
    return parts.join(' > ');
  }
  function target(el, edge) {
    const {left,right,top,bottom} = el.getBoundingClientRect();
    const box = {selector:selector(el), left,right,top,bottom};
    const start = edge === 'top' ? top : bottom - 6;
    for (let parent = el.parentElement; parent; parent = parent.parentElement) {
      const css = getComputedStyle(parent);
      const clip = parent.getBoundingClientRect();
      const x = clip.left + parent.clientLeft, y = clip.top + parent.clientTop;
      if ((css.overflowX !== 'visible' && (left < x-.5 || right > x+parent.clientWidth+.5)) ||
          (css.overflowY !== 'visible' && (start < y-.5 || start+6 > y+parent.clientHeight+.5))) {
        box.clipped = true;
        break;
      }
    }
    return box;
  }
  const groups = new Map();
  const scope = document.querySelector('dialog:modal') ?? document;
  const candidates = new Set(scope.querySelectorAll(strips));
  // Classed horizontal control groups can form a family without a landmark or declaration.
  for (const item of scope.querySelectorAll('button,a[href],[role="tab"],[aria-selected]')) {
    const parent = item.parentElement;
    if (!parent?.classList.length || candidates.has(parent) || parent.children.length<2) continue;
    const css = getComputedStyle(parent);
    if (css.display.includes('flex') && css.flexDirection.startsWith('row') &&
        parent.querySelectorAll(':scope > :is(button,a[href],[role="tab"],[aria-selected])').length>=2)
      candidates.add(parent);
  }
  for (const el of candidates) {
    if (!visible(el) || el.closest('[inert]')) continue;
    const items = [...el.querySelectorAll(selected)].filter(item => {
      let owner = item.parentElement;
      while (owner && !candidates.has(owner)) owner = owner.parentElement;
      return owner===el && visible(item);
    });
    const css = getComputedStyle(el);
    if (!el.matches(semantic) && !items.length &&
        !(css.display.includes('flex') && css.flexDirection.startsWith('row'))) continue;
    const family = el.dataset.component || el.dataset.holzRole ||
      (el.classList.contains('tabs') ? el.localName + '.tabs' : el.getAttribute('role') ||
        (el.classList.length ? el.localName + '.' + el.classList[0] : el.localName));
    if (!groups.has(family)) groups.set(family, []);
    groups.get(family).push({el, item:items.length === 1 ? items[0] : null});
  }
  const families = [], gaps = [];
  for (const [family, members] of groups) {
    if (new Set(members.map(({el}) => el.parentElement)).size < 2) continue;
    if (members.length > 12) gaps.push({family,reason:'Peer comparison limited to the first 12 visible strips'});
    families.push({family, members:members.slice(0,12).map(({el,item}) => ({
      host:selector(el.parentElement), strip:target(el,'bottom'), selected:item && target(item,'top')
    }))});
  }
  return {families,gaps,width:innerWidth,height:innerHeight,scale:devicePixelRatio};
}

// Decode off-origin from the fixture. Keep composited overlays in the samples,
// including pointer-transparent dividers that a DOM hit test would miss.
async function sampleEdges({png, families, width, height, scale}) {
  const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
  try {
    if (Math.abs(image.width-width*scale)>1 || Math.abs(image.height-height*scale)>1)
      throw new Error('Screenshot dimensions changed during peer measurement');
    const ctx = new OffscreenCanvas(image.width,image.height).getContext('2d',{willReadFrequently:true});
    ctx.drawImage(image,0,0);
    function measure(box, top) {
      const left = Math.round(box.left*scale), right = Math.round(box.right*scale);
      const depth = Math.ceil(6*scale);
      const y = Math.round((top ? box.top : box.bottom)*scale) - (top ? 0 : depth);
      if (box.clipped || left<0 || right>image.width || y<0 || y+depth>image.height ||
          box.right-box.left<18 || box.bottom-box.top<8) return {box,reason:'Edge clipped or too small'};
      const width = right-left;
      const {data} = ctx.getImageData(left,y,width,depth);
      const profiles = [];
      // Require local agreement within each third, so a coherent overlay can
      // change one part of the edge without a single icon deciding the result.
      for (let third=0; third<3; third++) {
        const samples = [];
        for (let i=0; i<7; i++) {
          const x = Math.floor(width*(third+(i+.5)/7)/3);
          const colors = [];
          for (let d=0; d<depth; d++) {
            const offset = 4*((top ? d : depth-1-d)*width+x);
            colors.push(Array.from(data.subarray(offset,offset+3)));
          }
          const base = colors.at(-1);
          const close = (a,b) => a.every((v,k) => Math.abs(v-b[k])<=6);
          if (colors.length<2 || !close(colors.at(-2),base)) continue;
          while (colors.length && close(colors.at(-1),base)) colors.pop();
          samples.push(JSON.stringify(colors));
        }
        const consensus = samples.find(value => samples.filter(other => other===value).length>=5);
        profiles.push(consensus === undefined ? null : JSON.parse(consensus));
      }
      return {box,profiles};
    }
    return families.map(({family,members}) => ({family,members:members.map(member => ({
      host:member.host, bottom:measure(member.strip,false), top:member.selected && measure(member.selected,true)
    }))}));
  } finally { image.close(); }
}

// Call once after setting the desired fixture state. Profiles list device-pixel
// RGB rows from the edge inward, excluding the local interior background.
export async function measurePeerEdges(page) {
  const result = {observations:[],findings:[],gaps:[]};
  const geometry = await page.evaluate(locatePeers);
  result.gaps.push(...geometry.gaps);
  geometry.families = geometry.families.filter(({members}) => new Set(members.map(m => m.host)).size>1);
  if (!geometry.families.length) return result;
  const {width,height,scale} = geometry;
  if (width*height*scale**2 > 16_777_216) {
    result.gaps.push({reason:'Peer edge viewport exceeds the 16 megapixel capture limit'});
    return result;
  }
  const png = await page.screenshot({type:'png',fullPage:false,scale:'device'});
  const decoder = await page.context().browser().newPage();
  let groups;
  try { groups = await decoder.evaluate(sampleEdges,{...geometry,png:png.toString('base64')}); }
  finally { await decoder.close(); }
  for (const {family,members} of groups) {
    for (const [i,a] of members.entries()) for (const b of members.slice(i+1)) {
      if (a.host===b.host) continue;
      for (const edge of ['bottom','top']) {
        const sides = [a[edge],b[edge]];
        if (sides.some(s => !s)) continue;
        const rule = edge==='bottom' ? 'peer-strip-bottom-edge' : 'peer-selected-top-edge';
        const selectors = sides.map(s => s.box.selector);
        const measurements = {family, deviceScaleFactor:scale, hosts:[a.host,b.host], sides};
        const comparable = [];
        for (let third=0; third<3; third++) {
          const [p,q] = sides.map(s => s.profiles?.[third]);
          if (p && q) comparable.push(p.length===q.length &&
            p.every((row,j) => row.every((v,k) => Math.abs(v-q[j][k])<=8)));
        }
        const hasPaint = sides.some(s => s.profiles?.some(profile => profile?.length));
        // Fractional device-pixel alignment can rasterize identical CSS stripes differently.
        const delta = (sides[0].box[edge] - sides[1].box[edge])*scale;
        const differentPhase = Math.abs(delta-Math.round(delta))>.1;
        let passes = null;
        if (comparable.includes(false)) {
          if (!differentPhase) passes = false;
        } else if (comparable.length===3 && hasPaint) passes = true;
        const observation = {rule,selectors,measurements,passes,
          status:passes===null ? 'inconclusive' : passes ? 'matched' : 'different'};
        result.observations.push(observation);
        if (passes===null) result.gaps.push({rule,selectors,reason:sides.find(s => s.reason)?.reason ??
          (differentPhase ? 'Edges fall at different fractional device-pixel positions' :
            hasPaint ? 'Insufficient agreement across the edge samples' : 'No distinct edge paint resolved')});
        if (passes===false) result.findings.push({...observation,proposal:'Review the differing painted edges across hosts.'});
      }
    }
  }
  return result;
}
