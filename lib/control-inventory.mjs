// Runs in the page. Keep DOM identity across Tab steps without marking the document.
function startInventory() {
  const roles = 'button link checkbox radio switch combobox textbox searchbox tab slider spinbutton scrollbar menuitem menuitemcheckbox menuitemradio option treeitem gridcell listbox radiogroup tablist tree menu menubar grid'.split(' ');
  const selector = ['button', 'a[href]', 'input', 'textarea', 'select', 'summary', '[tabindex]',
    '[contenteditable]:not([contenteditable="false"])', '[onclick]', 'audio[controls]', 'video[controls]',
    ...roles.map(role => '[role~="' + role + '"]')].join(',');
  const properties = ['gap', 'padding', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'lineHeight',
    'borderRadius', 'borderWidth', 'borderStyle', 'borderColor', 'color', 'backgroundColor',
    'backgroundImage', 'outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'boxShadow',
    'textDecoration', 'opacity'];
  const original = document.activeElement;
  const scroll = [scrollX, scrollY];
  const entries = new Map();
  const gaps = [];
  function gap(reason, id) {
    let group = gaps.find(item => item.reason === reason);
    if (!group) gaps.push(group = { reason });
    if (id && !group.controls?.includes(id)) (group.controls ??= []).push(id);
  }
  function flags(el) {
    const result = {};
    for (const key of ['pressed', 'selected', 'expanded', 'disabled', 'checked']) {
      if (el.hasAttribute('aria-' + key)) result[key] = el.getAttribute('aria-' + key);
    }
    if (el.matches(':disabled')) result.disabled = 'true';
    if (el.matches('input[type="checkbox"], input[type="radio"]'))
      result.checked = el.indeterminate ? 'mixed' : String(el.checked);
    if (el.matches('summary') && el.parentElement?.matches('details')) result.expanded = String(el.parentElement.open);
    return result;
  }
  function measure(el, id) {
    const css = getComputedStyle(el);
    const { x, y, width, height } = el.getBoundingClientRect();
    const result = { x: x + scrollX, y: y + scrollY, width, height };
    for (const key of properties) {
      const value = css[key];
      if (value.length > 256) gap('Long computed CSS values abbreviated.', id);
      result[key] = value.length > 256 ? value.slice(0, 255) + '…' : value;
    }
    if (el.parentElement) result.parentGap = getComputedStyle(el.parentElement).gap;
    return { ...result, ...flags(el) };
  }
  function target(el) {
    const parts = [];
    for (let node = el; node; node = node.parentElement) {
      if (node.id) {
        const anchor = '#' + CSS.escape(node.id);
        if (document.querySelectorAll(anchor).length === 1) {
          parts.unshift(anchor);
          break;
        }
      }
      let index = 1;
      for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling)
        if (prev.localName === node.localName) index++;
      parts.unshift(CSS.escape(node.localName) + ':nth-of-type(' + index + ')');
    }
    return parts.join(' > ');
  }
  const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_ELEMENT);
  const modal = [...document.querySelectorAll('dialog:modal')].at(-1);
  let scanned = 0;
  for (let el = walker.currentNode; el; el = walker.nextNode()) {
    if (++scanned > 4096 || entries.size === 64) {
      gap('Rest scan reached its element or control limit.');
      break;
    }
    if (el.shadowRoot || el.matches('iframe, frame'))
      gap('Inventory covers the main document light DOM only.');
    if ((modal && !modal.contains(el)) || el.closest('[inert]') || !el.matches(selector) ||
        !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const id = entries.size + 1;
    const row = { id, selector: target(el), tag: el.localName, role: el.getAttribute('role'),
      rest: el === original ? null : measure(el, id), focus: null };
    if (!row.rest) gap('Control already focused at initial capture.', id);
    entries.set(el, row);
  }
  const visited = new Set();
  if ([...entries.values()].some(row => ['pressed', 'checked', 'expanded', 'selected'].some(key => key in (row.rest ?? {}))))
    gap('Only current semantic states sampled. Alternate states require a prepared route or fixture.');
  function sample() {
    const el = document.activeElement;
    if (!el || visited.has(el) || el.matches('iframe, frame') || el.shadowRoot?.activeElement) return false;
    visited.add(el);
    const row = entries.get(el);
    if (!row) return true;
    const focused = measure(el, row.id);
    const changes = {};
    for (const key of new Set([...Object.keys(row.rest ?? {}), ...Object.keys(focused)]))
      if (focused[key] !== row.rest?.[key]) changes[key] = focused[key] ?? null;
    row.focus = { focusVisible: el.matches(':focus-visible'), changes };
    if (!row.rest) return true;
    if (!['outlineStyle', 'outlineWidth', 'outlineColor', 'outlineOffset', 'boxShadow', 'color',
      'backgroundColor', 'backgroundImage', 'borderColor', 'borderStyle', 'borderWidth',
      'textDecoration', 'opacity'].some(key => key in changes))
      gap('No control paint change measured on focus. Inspect the rendered indicator.', row.id);
    if (el.getAnimations().length) gap('Focus sampled during animation.', row.id);
    return true;
  }
  return {
    size: entries.size, sample,
    result() {
      for (const [el, row] of entries) {
        if (!row.focus) gap(el.matches(':disabled') ? 'Native disabled control.' :
          'Keyboard focus unobserved within the Tab walk.', row.id);
      }
      return { controls: [...entries.values()], gaps };
    },
    restore() {
      if (document.activeElement !== original) {
        if (original === document.body) document.activeElement?.blur?.();
        else if (original?.isConnected) original.focus?.({ preventScroll: true });
      }
      if (scrollX !== scroll[0] || scrollY !== scroll[1])
        window.scrollTo({ left: scroll[0], top: scroll[1], behavior: 'instant' });
    }
  };
}

// Use a disposable audit page. Application focus handlers run during real keyboard navigation.
export async function controlInventory(page) {
  const inventory = await page.evaluateHandle(startInventory);
  try {
    const size = await inventory.evaluate(scan => scan.size);
    for (let step = 0; size && step < 96; step++) {
      await page.keyboard.press('Tab');
      if (!await inventory.evaluate(scan => scan.sample())) break;
    }
    return await inventory.evaluate(scan => scan.result());
  } finally {
    try { await inventory.evaluate(scan => scan.restore()); }
    finally { await inventory.dispose(); }
  }
}
