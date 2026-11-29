import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function parseSource(bytes, { markLines = true } = {}) {
  const marker = markLines ? 'data-holz-' + randomUUID() : '';
  const parser = fileURLToPath(new URL('./html-source.py', import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn('python3', [parser, marker], { stdio: 'pipe' });
    const chunks = [];
    let error = '';
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.stderr.on('data', chunk => { error += chunk; });
    child.on('error', reject);
    child.stdin.on('error', reject);
    child.on('close', code => {
      if (code !== 0) return reject(new Error(error || 'HTML source parser failed'));
      try { resolve({ ...JSON.parse(Buffer.concat(chunks)), marker }); }
      catch (cause) { reject(cause); }
    });
    child.stdin.end(bytes);
  });
}

export function describe({ tag, attrs, text }) {
  const native = {
    button: 'button', select: 'combobox', textarea: 'textbox', img: 'img',
    nav: 'navigation', table: 'table', a: attrs.href !== undefined && 'link',
    h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading',
  };
  if (['script','style','meta','link','head','html','body','title','template','base'].includes(tag)) return;
  let role = attrs.role || native[tag];
  if (tag === 'input' && !attrs.role) {
    const type = (attrs.type || 'text').toLowerCase();
    if (type === 'hidden') return;
    role = ({ submit: 'button', reset: 'button', button: 'button', image: 'button',
      radio: 'radio', checkbox: 'checkbox', range: 'slider', number: 'spinbutton', search: 'searchbox' })[type] || 'textbox';
  }
  const component = attrs['data-holz-role'] || attrs['data-component'] || attrs['data-role'];
  const classes = (attrs.class || '').split(/\s+/).filter(Boolean).sort().join(' ');
  const dataset = Object.entries(attrs).filter(([k]) => k.startsWith('data-') && k !== 'data-holz-key').sort();
  if (!component && !role && !classes && !attrs.style && !dataset.length) return;
  if (!component && role === 'heading') {
    const level = attrs['aria-level'] || (/^h[1-6]$/.test(tag) ? tag.slice(1) : '2');
    role = 'heading-' + level;
  }
  role = component || role || tag;
  const label = (attrs['aria-label'] || attrs.alt || text || attrs.title || attrs.value || classes || tag)
    .trim().replace(/\s+/g, ' ').slice(0, 120);
  return { role, label, signature: [classes, attrs.style || '', dataset], variantLabel:
    attrs['data-variant'] || attrs['data-holz-variant'] || classes || label };
}


export function identity(attrs) {
  const key = attrs['data-holz-key'] || attrs.id;
  return key ? {key} : {};
}
