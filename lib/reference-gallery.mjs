import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { list } from './store.mjs';

const escape = value => String(value).replace(/[&<>"']/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[ch]);
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');

// Snapshot writes can overlap gallery generation. A prefix ending mid-chunk
// must never acquire its own approval command.
function dimensions(bytes) {
  if (!bytes.subarray(0, 8).equals(pngSignature)) return;
  let size, hasData = false;
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const end = offset + 8 + length;
    if (end + 4 > bytes.length || crc32(bytes.subarray(offset + 4, end)) !== bytes.readUInt32BE(end)) return;
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13) return;
      size = [bytes.readUInt32BE(offset + 8), bytes.readUInt32BE(offset + 12)];
      if (size.includes(0)) return;
    }
    if (type === 'IDAT' && length) hasData = true;
    if (type === 'IEND') return hasData && !length && end + 4 === bytes.length ? size : undefined;
    offset = end + 4;
  }
}

async function image(file, expected) {
  try {
    if (await realpath(file) !== file) return { problem: 'Image path contains a symbolic link.' };
    const handle = await open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      const target = await lstat(file);
      if (!stat.isFile() || target.dev !== stat.dev || target.ino !== stat.ino || await realpath(file) !== file)
        return { problem: 'Expected a local image file.' };
      const bytes = await handle.readFile();
      const size = dimensions(bytes);
      if (!size) return { problem: 'Incomplete or invalid PNG.' };
      const hash = createHash('sha256').update(bytes).digest('hex');
      if (expected !== undefined && expected !== hash) return { problem: 'Approved SHA-256 differs from the image.' };
      return { size, hash, src: 'data:image/png;base64,' + bytes.toString('base64') };
    } finally { await handle.close(); }
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    if (['ELOOP', 'ENOTDIR', 'EACCES'].includes(err.code)) return { problem: 'Image path is unavailable.' };
    throw err;
  }
}

async function reference(root, r) {
  const hasBaseline = Boolean(r.hash || r.image);
  let approved = {};
  if (hasBaseline) {
    if (/^[a-f0-9]{64}$/.test(r.hash) && /^\.holz\/references\/[a-zA-Z0-9][a-zA-Z0-9_.-]*\.png$/.test(r.image)) {
      approved = await image(path.join(root, r.image), r.hash);
      if (!approved.hash && !approved.problem) approved.problem = 'Approved file is missing.';
    } else approved.problem = 'Incomplete or invalid approved reference.';
  }
  const candidate = await image(path.join(root, '.holz/cache/snapshots', r.id + '.png'));
  let status;
  if (approved.problem || candidate.problem) status = 'Evidence issue';
  else if (!candidate.hash) status = 'Awaiting snapshot';
  else if (!approved.hash) status = 'Awaiting approval';
  else status = approved.hash === candidate.hash ? 'Matches approved' : 'Changed';
  return { r, approved, candidate, status };
}

function preview(label, img, empty) {
  return '<figure><figcaption>' + label + (img.size ? ' · ' + img.size.join(' × ') : '') +
    '</figcaption>' + (img.src ? '<img alt="' + label + ' screenshot" src="' + img.src + '">' :
      '<p class="missing">' + escape(img.problem || empty) + '</p>') + '</figure>';
}

const display = value => typeof value === 'string' ? value : JSON.stringify(value);
const stateOf = r => display(r.state) || 'Unspecified';
const themeOf = r => display(r.theme) || 'light';
function card({ r, approved, candidate, status }) {
  const metadata = [['State', stateOf(r)], ['Theme', themeOf(r)], ['Fixture', r.fixture],
    ['Viewport', r.viewport && (r.viewport.width + ' × ' + r.viewport.height)], ['Context', r.context],
    ['Steps', r.steps], ['Linked records', r.links?.join(', ')], ['Approved on', r.approvedAt]];
  const fields = metadata.filter(([, value]) => value != null && value !== '')
    .map(([key, value]) => '<div><dt>' + key + '</dt><dd>' + escape(display(value)) + '</dd></div>').join('');
  const overlay = candidate.src && approved.src && String(candidate.size) === String(approved.size);
  const command = candidate.hash && 'holz approve ' + r.id + ' ' + candidate.hash;
  return `<article data-state="${escape(stateOf(r))}" data-theme="${escape(themeOf(r))}" data-status="${status}">
    <header><div><h2>${escape(r.title)}</h2><code>${escape(r.id)}</code></div><strong>${status}</strong></header>
    <dl>${fields}</dl>
    ${overlay ? '<button type="button" aria-pressed="false">Overlay</button><label hidden class="mix">Candidate opacity <input type="range" min="0" max="100" value="50"><output>50%</output></label>' : ''}
    <div class="images">${preview('Approved', approved, 'No approved image.')}${preview('Latest candidate', candidate, 'No snapshot on disk.')}</div>
    ${command ? '<div class="command"><span>Approval command</span><code>' + escape(command) + '</code></div>' : ''}
  </article>`;
}

function filter(label, values) {
  const options = [...new Set(values)].sort().map(v => '<option>' + escape(v) + '</option>').join('');
  const id = label.toLowerCase();
  return '<div class="field"><label for="' + id + '">' + label + '</label><select id="' + id +
    '"><option value="">All</option>' + options + '</select></div>';
}

const css = `
:root{font:16px/1.5 system-ui,sans-serif;color:#24231f;background:#f7f5ef;--line:#c9c5ba;--paper:#fffefa;--muted:#625e54;--clay:#843d2e}
*{box-sizing:border-box}[hidden]{display:none!important}body{margin:0}main{max-width:1240px;margin:auto;padding:32px clamp(16px,4vw,52px) 64px}
h1,h2,p,figure,dd{margin:0}h1{font-size:clamp(32px,4vw,46px);letter-spacing:-.045em}h2{font-size:22px;letter-spacing:-.02em}
.toolbar,article header,.mix{display:flex;align-items:center;gap:16px;flex-wrap:wrap}.toolbar{margin:24px 0 12px;align-items:end}.toolbar .field,.toolbar>label{display:grid;gap:4px;max-width:100%}.toolbar>label{flex:1 1 220px}
label,.command span,dt,figcaption{font-size:14px;font-weight:600}.toolbar input,select,button{font:inherit;background:var(--paper);border:1px solid #837e72;border-radius:5px;padding:8px 12px;min-height:42px;color:inherit;max-width:100%}
input,select{min-width:0}button,select{cursor:pointer}button:hover,button[aria-pressed=true]{color:white;background:var(--clay)}:focus-visible{outline:3px solid #286290;outline-offset:2px}
article{border:1px solid var(--line);background:var(--paper);border-radius:8px;padding:clamp(14px,3vw,28px);margin:16px 0;overflow-wrap:anywhere}header{justify-content:space-between}header strong{color:var(--clay);font-size:15px}
code{font:14px/1.5 ui-monospace,monospace}dl{display:flex;flex-wrap:wrap;gap:8px 24px;margin:16px 0}dt,.command span,#count{color:var(--muted)}.images{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:12px 0}
figure{min-width:0}figcaption{padding:5px 0}img{display:block;width:100%;height:auto;border:1px solid var(--line)}.missing{padding:24px 12px;border:1px dashed var(--line);color:var(--muted)}
.command{display:grid;gap:4px;padding-top:12px;border-top:1px solid var(--line)}.mix{display:inline-flex;margin:4px 12px}.mix input{accent-color:var(--clay);max-width:100%}
.images.overlay{grid-template-columns:minmax(0,1fr)}.overlay figure{grid-area:1/1}.overlay figcaption{display:none}.overlay figure:last-child{opacity:var(--opacity,.5)}
@media(max-width:640px){.images{grid-template-columns:minmax(0,1fr)}.toolbar{gap:8px}.toolbar label{max-width:100%}.mix{margin-left:0}}
`;

function controls() {
  const cards = [...document.querySelectorAll('article')];
  const search = document.getElementById('search');
  const selects = [...document.querySelectorAll('select')];
  function update() {
    let count = 0;
    for (const card of cards) {
      card.hidden = !card.textContent.toLowerCase().includes(search.value.trim().toLowerCase()) ||
        selects.some(s => s.value && card.dataset[s.id] !== s.value);
      if (!card.hidden) count++;
    }
    document.getElementById('count').textContent = count + ' of ' + cards.length + ' references';
    document.getElementById('empty').hidden = count > 0;
  }
  search.addEventListener('input', update);
  for (const select of selects) select.addEventListener('change', update);
  for (const card of cards) {
    const toggle = card.querySelector('button');
    if (!toggle) continue;
    const images = card.querySelector('.images');
    const mix = card.querySelector('.mix');
    toggle.addEventListener('click', () => {
      const active = images.classList.toggle('overlay');
      toggle.setAttribute('aria-pressed', String(active));
      mix.hidden = !active;
    });
    mix.querySelector('input').addEventListener('input', event => {
      images.style.setProperty('--opacity', Number(event.target.value) / 100);
      mix.querySelector('output').value = event.target.value + '%';
    });
  }
  update();
}

export async function referenceGallery(root) {
  root = await realpath(root);
  let cache = root;
  for (const part of ['.holz', 'cache']) {
    cache = path.join(cache, part);
    await mkdir(cache, { recursive: true });
    if (await realpath(cache) !== cache) throw new Error('Expected a project-local cache directory');
  }
  const recordsDir = path.join(root, '.holz/records');
  try {
    if (await realpath(recordsDir) !== recordsDir) throw new Error('Expected a project-local records directory');
  } catch (err) { if (err.code !== 'ENOENT') throw err; }
  const refs = [];
  for (const r of list(root)) if (r.type === 'reference') refs.push(await reference(root, r));
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reference comparison · Holz</title><style>${css}</style></head><body><main><h1>Reference comparison</h1>
<div class="toolbar"><label>Search references<input type="search" id="search"></label>
${filter('Status', refs.map(ref => ref.status))}${filter('State', refs.map(({r}) => stateOf(r)))}${filter('Theme', refs.map(({r}) => themeOf(r)))}</div>
<p id="count" role="status"></p>${refs.map(card).join('\n')}<p id="empty" hidden>${refs.length ? 'No references match these filters.' : 'No reference records in this project.'}</p>
</main><script>(${controls.toString()})();</script></body></html>`;
  const file = path.join(cache, 'reference-gallery.html');
  const tmp = path.join(cache, randomUUID() + '.tmp');
  try {
    await writeFile(tmp, html, { flag: 'wx', mode: 0o600 });
    await rename(tmp, file);
  } finally { await rm(tmp, { force: true }); }
  return file;
}
