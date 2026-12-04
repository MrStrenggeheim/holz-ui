import { createRequire } from 'node:module';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFile, realpath } from 'node:fs/promises';
import { inside, sourceFiles } from '../lib/files.mjs';
import { describe, identity } from './source.mjs';
import { readRoute } from './read-route.mjs';

export function playwright(root) {
  const local = createRequire(path.join(root, 'package.json'));
  const framework = createRequire(import.meta.url);
  const override = process.env.HOLZ_PLAYWRIGHT;
  function* resolvers() {
    yield local;
    if (!override) {
      for (const manifest of sourceFiles(root, ['.'], file => path.basename(file) === 'package.json')) {
        if (manifest !== 'package.json') yield createRequire(path.join(root, manifest));
      }
    }
    yield framework;
  }
  for (const resolver of resolvers()) {
    let entry;
    try { entry = resolver.resolve(override || 'playwright'); }
    catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND' || override) throw error;
      continue;
    }
    return { chromium: resolver(entry).chromium, version: resolver(
      resolver.resolve((override || 'playwright') + '/package.json')).version };
  }
}

export const properties = ('color background-color background-image border-top-color border-right-color ' +
  'border-bottom-color border-left-color border-top-style border-right-style border-bottom-style border-left-style ' +
  'border-top-width border-right-width border-bottom-width border-left-width border-top-left-radius ' +
  'border-top-right-radius border-bottom-left-radius border-bottom-right-radius font-family font-size font-weight ' +
  'font-style line-height letter-spacing text-transform text-decoration-line opacity box-shadow padding-top ' +
  'padding-right padding-bottom padding-left gap').split(' ');

const types = { '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2', '.html': 'text/html', '.htm': 'text/html', '.js': 'application/javascript' };
const origin = 'http://holz-static.invalid';

export async function rendered(browser, { targetRoot, file, source, route, settings, saveImage, inspect, onRoute, collectRows = true, deviceScaleFactor = 1 }) {
  const page = await browser.newPage({ viewport: settings.viewport, colorScheme: settings.theme, serviceWorkers: 'block',
    javaScriptEnabled: !source, reducedMotion: 'reduce', deviceScaleFactor });
  const dependencies = new Map();
  const warnings = new Set();
  try {
    const url = source ? origin + '/' + file.split('/').map(encodeURIComponent).join('/') : route.url;
    if (source) await page.route('**/*', async request => {
      const resource = new URL(request.request().url());
      try {
        if (resource.origin !== origin) throw new Error('External static resource omitted: ' + resource.origin);
        const asset = decodeURIComponent(resource.pathname.slice(1));
        if (asset === file && request.request().isNavigationRequest()) {
          return await request.fulfill({ contentType: 'text/html; charset=utf-8', body: source.html });
        }
        const full = inside(targetRoot, asset);
        dependencies.set(asset, null);
        if (await realpath(full) !== full) throw new Error('Symlink resource omitted: ' + asset);
        const body = await readFile(full);
        dependencies.set(asset, createHash('sha256').update(body).digest('hex'));
        await request.fulfill({ contentType: types[path.extname(asset)] || 'application/octet-stream', body });
      } catch (error) {
        warnings.add(error.message);
        await request.abort();
      }
    });
    const response = inspect && !source ? await readRoute(page, url, settings.timeout, warnings, settings.readResponses)
      : await page.goto(url, { timeout: settings.timeout });
    onRoute?.(file ?? page.url());
    if (!response?.ok()) throw new Error('Could not render ' + page.url() + ' (HTTP ' + response?.status() + ')');
    if (route?.waitFor) await page.locator(route.waitFor).first().waitFor({ timeout: settings.timeout });
    await page.waitForFunction(() => document.fonts.status === 'loaded', null, { timeout: settings.timeout });
    if (!collectRows) {
      await inspect(page);
      return { rows: [], dependencies: [...dependencies], warnings: [...warnings] };
    }
    const elements = await page.evaluateHandle(() => Array.from(document.querySelectorAll('body *')));
    const samples = await elements.evaluate((nodes, { marker, properties }) => nodes.flatMap((el, index) => {
      if (!el.getClientRects().length) return [];
      const css = getComputedStyle(el);
      if (css.visibility !== 'visible') return [];
      const attrs = Object.fromEntries(Array.from(el.attributes).filter(a => a.name !== marker).map(a => [a.name, a.value]));
      return [{ tag: el.localName, attrs, text: el.innerText, index,
        line: marker ? Number(el.getAttribute(marker)) || null : null,
        styles: Object.fromEntries(properties.map(p => [p, css.getPropertyValue(p)])) }];
    }), { marker: source?.marker, properties: settings.properties });
    const rows = [];
    for (const sample of samples) {
      const descriptor = describe(sample);
      if (!descriptor) continue;
      const usage = { file: file || page.url(), label: descriptor.label, line: sample.line, ...identity(sample.attrs) };
      if (settings.screenshots) {
        const handle = await elements.getProperty(String(sample.index));
        try {
          const png = await handle.asElement().screenshot({ timeout: settings.timeout, animations: 'disabled' });
          usage.image = await saveImage(png);
        } catch (error) { warnings.add('Screenshot unavailable for ' + usage.label + ': ' + error.message); }
        finally { await handle.dispose(); }
      }
      rows.push({ ...descriptor, styles: sample.styles, usage, evidence: 'computed' });
    }
    if (inspect) await inspect(page);
    return { rows, dependencies: [...dependencies], warnings: [...warnings] };
  } finally { await page.close(); }
}
