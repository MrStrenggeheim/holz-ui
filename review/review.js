const main = document.querySelector('main');
const dialog = document.querySelector('dialog');
const impact = document.querySelector('#impact');
const confirm = document.querySelector('#confirm');
const status = document.querySelector('#status');
const lifetime = document.querySelector('#lifetime');
const consent = document.querySelector('#init-consent');
const initialize = consent.querySelector('input');
let model, group, variant, scope, page, revision;
let mode = 'selected', action = 'adopt', why = new Set();
const actions = { adopt: 'Adopt variant', exception: 'Keep as exception', defer: 'Defer decision' };

function el(tag, text, cls) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
function button(text, click, cls) {
  const b = el('button', text, cls);
  b.type = 'button';
  b.onclick = click;
  return b;
}
function select(title, options, value, change) {
  const label = el('label', title);
  const s = el('select');
  for (const [id, name] of options) s.add(new Option(name, id));
  s.value = value;
  s.onchange = () => change(s.value);
  label.append(s);
  return label;
}
function section(title) {
  const bar = el('div', undefined, 'section-head');
  bar.append(el('h2', title));
  main.append(bar);
  return bar;
}
function choose(g) {
  group = g;
  variant = g?.variants[0];
  page = 0;
  scope = new Set(usages().map(u => u.index));
  mode = 'selected';
  action = 'adopt';
  why = new Set();
}
function usages() { return group?.variants.flatMap(v => v.usages) ?? []; }
function image(src, alt) {
  const img = el('img');
  img.alt = alt;
  img.src = src;
  img.loading = 'lazy';
  img.onerror = () => img.replaceWith(el('small', 'Image unavailable'));
  return img;
}
// Restrict audited styles to specimen appearance. Layout remains inside a paint-contained cell.
const appearance = /^(?:color|background(?:-color|-image)?|font(?:-family|-size|-style|-weight)?|line-height|letter-spacing|text-(?:align|decoration(?:-line)?|transform|shadow)|padding(?:-(?:top|right|bottom|left|block|inline))?|border(?:-(?:radius|width|style|color|top|right|bottom|left)(?:-(?:width|style|color|radius))?)?|border-(?:top|bottom)-(?:left|right)-radius|box-shadow|gap|opacity)$/;
function sample(styles, label) {
  const box = el('div', undefined, 'sample');
  const item = el('span', label || 'Sample', 'specimen');
  for (const [name, value] of Object.entries(styles ?? {})) {
    if (name === 'background-image' && value !== 'none' && !/^(?:repeating-)?(?:linear|radial|conic)-gradient\([#a-z0-9.,% ()/-]+\)$/i.test(value)) continue;
    if (appearance.test(name) && typeof value === 'string' && !/[\\@]|url\s*\(|image-set\s*\(|var\s*\(/i.test(value)) item.style.setProperty(name, value);
  }
  box.append(item);
  return box;
}
function styleDetails(styles) {
  const details = el('details');
  details.append(el('summary', 'Style properties'), el('pre', Object.entries(styles ?? {}).map(([k,v]) => k + ': ' + v).join('\n') || 'No captured properties'));
  return details;
}
function renderGallery() {
  const records = model.records.filter(r => r.type !== 'concept').sort((a,b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
  main.append(el('h1', 'Gallery'));
  for (const [type, title] of [['decision','Past decisions'],['reference','References']]) {
    section(title);
    const items = records.filter(r => r.type === type);
    if (!items.length) { main.append(el('p', 'No ' + title.toLowerCase() + ' yet.', 'meta')); continue; }
    const grid = el('div', undefined, 'grid');
    for (const r of items) {
      const card = el('article', undefined, 'card');
      if (r.thumbnail) card.append(image(r.thumbnail, r.title));
      else if (r.styles) card.append(sample(r.styles, r.role || r.title));
      card.append(el('h3', r.title));
      if (r.action) card.append(el('p', actions[r.action] ?? r.action));
      if (r.lifetime) card.append(el('small', {once:'This review only', user:'Personal preference', project:'Saved to project'}[r.lifetime]));
      if (Array.isArray(r.scope)) card.append(el('small', r.scope.length + ' selected · ' + (r.includesFuture ? 'Includes future instances' : 'Current usages')));
      if (r.description) card.append(el('p', r.description));
      if (r.why?.length && Array.isArray(r.why)) card.append(el('p', r.why.join(' · ')));
      grid.append(card);
    }
    main.append(grid);
  }
}
function renderReview() {
  const intro = el('div', undefined, 'intro'), heading = el('div');
  heading.append(el('h1', 'Design review'), el('p', group ? group.variants.length + ' variants · ' + usages().length + ' original usages' : 'No audited groups yet.'));
  intro.append(heading);
  if (group) intro.append(select('Review group', model.groups.map(g => [g.id, g.role]), group.id, id => { choose(model.groups.find(g => g.id === id)); render(); }));
  main.append(intro);
  const concepts = model.records.filter(r => r.type === 'concept');
  if (!group && concepts.length) {
    section('Concept comparison');
    const grid = el('div', undefined, 'grid');
    for (const c of concepts) {
      const card = el('article', undefined, 'card');
      card.append(sample(c.styles, c.title), el('h3', c.title), el('p', c.description ?? c.body ?? ''));
      grid.append(card);
    }
    main.append(grid);
  }
  if (!group || !variant) return;
  const concept = group.kind === 'concept';
  const head = section(concept ? 'Compare directions' : 'Compare variants');
  const pages = Math.ceil(group.variants.length / 3);
  if (pages > 1) head.append(select('Options', Array.from({length:pages}, (_,i) => [i, (i * 3 + 1) + '–' + Math.min(i * 3 + 3, group.variants.length)]), page, i => { page = Number(i); render(); }));
  const grid = el('div', undefined, 'grid');
  const common = usages()[0]?.label || group.role;
  for (const v of group.variants.slice(page * 3, page * 3 + 3)) {
    const card = el('article', undefined, 'card' + (v === variant ? ' selected' : ''));
    const pick = button(v === variant ? 'Selected' : 'Preview variant', () => { variant = v; render(); document.querySelector('.selected button')?.focus(); });
    pick.setAttribute('aria-pressed', String(v === variant));
    pick.setAttribute('aria-label', 'Preview ' + v.label);
    const capture = v.usages[0]?.image;
    card.append(concept && capture ? image(capture, v.label) : sample(v.styles, common), el('h3', v.label), pick);
    if (!concept) card.append(styleDetails(v.styles));
    grid.append(card);
  }
  main.append(grid);
  if (concept) {
    mode = 'concept';
    scope = new Set([variant.usages[0].index]);
    const controls = el('div', undefined, 'controls');
    controls.append(select('Direction decision', [['adopt','Approve direction'],['defer','Defer decision']], action, v => { action = v; }), button('Review impact', showImpact, 'primary'));
    main.append(controls);
    return;
  }
  const scopeHead = section('Usage scope');
  scopeHead.append(select('Apply to', [['selected','Selected usages'],['project','Project-wide, including future instances']], mode, value => { mode = value; update(); }));
  const hint = el('p', undefined, 'meta');
  const cols = el('div', undefined, 'column-head');
  cols.append(el('span','Include usage'),el('span','Original'),el('span', 'Preview · ' + variant.label));
  main.append(hint, cols);
  for (const v of group.variants) for (const u of v.usages) {
    const row = el('div', undefined, 'usage');
    const label = el('label'), check = el('input'), text = el('span', u.label);
    text.append(el('small', u.file + ':' + u.line));
    check.type = 'checkbox';
    check.checked = scope.has(u.index);
    label.append(check,text);
    const before = el('div', undefined, 'original'), after = el('div');
    before.append(el('span','Original','caption'), u.image ? image(u.image, 'Original capture of ' + u.label) : sample(v.styles,u.label));
    function preview() {
      after.replaceChildren(el('span','Preview','caption'), sample(scope.has(u.index) && action === 'adopt' ? variant.styles : v.styles, u.label));
    }
    check.onchange = () => { if (check.checked) scope.add(u.index); else scope.delete(u.index); preview(); update(); };
    preview();
    row.append(label,before,after); main.append(row);
  }
  const controls = el('div', undefined, 'controls');
  controls.append(select('Decision', Object.entries(actions), action, value => { action = value; render(); document.querySelector('.controls select').focus(); }));
  const reasons = el('div');
  reasons.append(el('small', 'Why (optional)'));
  const chips = el('div', undefined, 'chips');
  for (const r of model.reasons) {
    const b = button(r, () => { if (why.has(r)) why.delete(r); else why.add(r); b.setAttribute('aria-pressed', String(why.has(r))); });
    b.setAttribute('aria-pressed', String(why.has(r))); chips.append(b);
  }
  reasons.append(chips);
  const review = button('Review impact', showImpact, 'primary');
  controls.append(reasons,review); main.append(controls);
  function update() {
    hint.textContent = scope.size + ' of ' + usages().length + ' included.' + (mode === 'project' ? ' Unchecked usages are explicit exceptions. Future instances are included.' : '');
    review.disabled = !scope.size;
  }
  update();
}
function render() {
  main.replaceChildren();
  const gallery = location.hash === '#gallery';
  for (const a of document.querySelectorAll('nav a')) {
    if (a.hash === (gallery ? '#gallery' : '#review')) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  }
  if (gallery) renderGallery(); else renderReview();
}
function showImpact() {
  revision = model.revision;
  impact.replaceChildren(el('p', actions[action] + ' · ' + variant.label), el('p', scope.size + ' current usages' + (mode === 'project' ? ' and future instances of ' + group.role : '')));
  const list = el('ul');
  for (const u of usages()) if (scope.has(u.index) || mode === 'project') list.append(el('li', (scope.has(u.index) ? '' : 'Exception · ') + u.label + ' · ' + u.file + ':' + u.line));
  impact.append(list);
  lifetime.querySelector('[value=user]').disabled = !model.canRemember || action !== 'adopt';
  lifetime.value = model.defaultLifetime;
  updateDestination();
  dialog.showModal();
}
function updateDestination() {
  const project = lifetime.value === 'project';
  const concept = mode === 'concept' && action === 'adopt';
  const messages = {
    once: 'Keep the decision in this review until it closes.',
    user: 'Remember this treatment as guidance for future reviews.',
    project: 'Save the decision in the project gallery at ' + model.projectPath + '.',
  };
  document.querySelector('#destination').textContent = messages[lifetime.value] + (concept ?
    (project ? ' Save the verified PNG as a project reference.' : ' Keep the verified PNG in this review until it closes.') : '');
  consent.hidden = !project || model.projectExists;
  consent.querySelector('code').textContent = model.projectPath;
  initialize.checked = false;
  confirm.disabled = !consent.hidden;
}
lifetime.onchange = updateDestination;
initialize.onchange = () => { confirm.disabled = !initialize.checked; };
async function load() {
  const response = await fetch('/api/state');
  if (!response.ok) throw Error('Could not load the review. Reload to retry.');
  return response.json();
}
confirm.onclick = async () => {
  confirm.disabled = true;
  lifetime.disabled = initialize.disabled = true;
  try {
    const response = await fetch('/api/decisions', {method:'POST',headers:{'Content-Type':'application/json','X-Review-Token':model.token},body:JSON.stringify({revision,groupId:group.id,variantId:variant.id,scope:[...scope],scopeMode:mode,action,why:[...why],lifetime:lifetime.value,initIfMissing:!consent.hidden && initialize.checked})});
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 409) { model = await load(); dialog.close(); render(); status.textContent = data.error.replace('Reload and check','Check'); return; }
      throw Error(data.error);
    }
    dialog.close();
    status.textContent = 'Decision saved.';
    model = await load();
    location.hash = 'gallery';
    render();
  } catch (e) {
    const msg = el('p',e.message || 'Save failed. Check the connection and retry.','error');
    msg.setAttribute('role','alert'); impact.append(msg); confirm.disabled = false;
  } finally { lifetime.disabled = initialize.disabled = false; }
};
try {
  model = await load();
  choose(model.groups[0]);
  render();
  window.addEventListener('hashchange', render);
} catch (e) { main.replaceChildren(el('p',e.message,'error')); }
