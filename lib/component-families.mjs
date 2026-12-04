// Runs in Chromium before pointer and keyboard sampling change the initial state.
export function componentFamilies() {
  const members = new Map();
  const shown = el => el.checkVisibility({visibilityProperty:true}) && el.getBoundingClientRect().height > 0;
  const round = n => Math.round(n * 10) / 10;
  const modal = document.querySelector('dialog:modal');
  const scope = modal ?? document.body;
  for (const el of scope.querySelectorAll('[data-component],[data-holz-role],section[class],article[class],header[class],nav[class]')) {
    if (!shown(el) || el.children.length < 2) continue;
    const named = el.dataset.component || el.dataset.holzRole;
    const family = named || (el.localName + '.' + el.classList[0]);
    if (!members.has(family)) members.set(family,[]);
    const rows = members.get(family);
    if (rows.length >= 12) continue;
    const parts = [];
    for (const part of [...el.children].filter(shown).slice(0,8)) {
      if (part.getAttribute('role') === 'separator') continue;
      const css = getComputedStyle(part);
      const rect = part.getBoundingClientRect();
      // Follow a sole layout wrapper to the first content box. Stop on interactive or painted content.
      let child = [...part.children].find(shown);
      while (child && ['DIV','NAV','UL','OL','LI','SECTION'].includes(child.tagName) &&
        !child.matches('[tabindex],[role=button]') && child.children.length) {
        const layout = getComputedStyle(child);
        const visible = [...child.children].filter(shown);
        if (visible.length > 1 && (layout.display.includes('grid') ||
            (layout.display.includes('flex') && layout.flexDirection.startsWith('row')))) break;
        const first = visible[0];
        if (!first) break;
        child = first;
      }
      parts.push({
        name:part.dataset.holzPart || part.classList[0] || part.localName,
        padding:[css.paddingTop,css.paddingRight,css.paddingBottom,css.paddingLeft],
        firstContentInset:child && shown(child) && part.scrollTop===0 ? round(child.getBoundingClientRect().top-rect.top-part.clientTop) : null,
        firstBox:child && (child.id || child.classList[0] || child.localName),
        font:css.fontSize, background:css.backgroundColor, hovered:part.matches(':hover')
      });
    }
    rows.push({instance:el.id || el.getAttribute('aria-label') || el.querySelector('header')?.textContent?.trim().slice(0,70) || el.localName,
      parent:el.parentElement?.id || el.parentElement?.classList[0] || el.parentElement?.localName,parts});
  }
  return [...members].filter(([,instances])=>instances.length>1).map(([family,instances])=>({family,instances}));
}
