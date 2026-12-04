const rule = 'painted-edge-continuity';

// Use the configured selectors as the evidence identity; duplicate matches have no stable target.
function locatePairs(pairs) {
  function side(selector, index) {
    let matches;
    try { matches = document.querySelectorAll(selector); }
    catch { return { reason: 'Invalid CSS selector: ' + selector }; }
    if (matches.length !== 1) return { reason: 'Expected one match for ' + selector + ', found ' + matches.length };
    const element = matches[0];
    const { left, right, top, bottom } = element.getBoundingClientRect();
    const box = { left, right, top, bottom };
    if (!element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || bottom - top < 1)
      return { box, reason: 'Target is hidden or empty' };
    const seam = index === 0 ? right : left;
    const span = Math.min(72, right - left);
    if (seam < 0 || seam > innerWidth || span < 16 || bottom - 8 < 0 || bottom + 8 > innerHeight)
      return { box, reason: 'Insufficient visible space around the edge' };
    const offsets = [.125, .3125, .5, .6875, .875].map(f => f * span);
    // Let wider bands contribute evidence beyond an active tab or an icon.
    for (const offset of [96, 128, 160]) if (offset + 8 < right - left) offsets.push(offset);
    const strips = [];
    for (const offset of offsets) {
      const x = seam + (index === 0 ? -1 : 1) * offset;
      const width = Math.min(5, span / 8);
      if (x - width / 2 < 0 || x + width / 2 > innerWidth) continue;
      const hit = document.elementFromPoint(x, bottom - Math.min(1, (bottom - top) / 2));
      if (!element.contains(hit) && !hit?.contains(element)) continue;
      strips.push({ x, width, nearSeam: offset <= span });
    }
    return { box, strips };
  }
  const targets = pairs.map(selectors => {
    const sides = selectors.map(side);
    let reason = sides.find(s => s.reason)?.reason;
    if (!reason) {
      const [a, b] = sides.map(s => s.box);
      if (b.left - a.right < -1 || b.left - a.right > 8 || Math.min(a.bottom, b.bottom) <= Math.max(a.top, b.top))
        reason = 'Targets do not share an adjacent horizontal seam';
    }
    return { selectors, sides, reason };
  });
  return { targets, deviceScaleFactor: devicePixelRatio, width: innerWidth, height: innerHeight };
}

// Run in a blank page. The inspected application's scripts never receive the screenshot.
async function sampleImage({ png, targets, width, height, deviceScaleFactor: scale }) {
  const bytes = Uint8Array.from(atob(png), char => char.charCodeAt(0));
  const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
  try {
    if (Math.abs(image.width - width * scale) > 1 || Math.abs(image.height - height * scale) > 1)
      throw new Error('Screenshot dimensions disagree with the measured viewport and scale');
    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    function distance(a, b) {
      return Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
    }
    function scan({ x, width }, bottom) {
      const left = Math.round((x - width / 2) * scale);
      const top = Math.round((bottom - 8) * scale);
      const w = Math.max(1, Math.round((x + width / 2) * scale) - left);
      const h = Math.round((bottom + 8) * scale) - top;
      const { data } = ctx.getImageData(left, top, w, h);
      const rows = [];
      for (let y = 0; y < h; y++) {
        const start = y * w * 4;
        const first = data.subarray(start, start + 3);
        for (let i = 1; i < w; i++) {
          if (distance(first, data.subarray(start + 4 * i)) > 6) return { x, reason: 'Nonuniform strip' };
        }
        rows.push(first);
      }
      const upper = rows[0], lower = rows.at(-1);
      const foreground = rows.map(row => Math.min(distance(row, upper), distance(row, lower)));
      // Require a solid run against the local backgrounds on both sides of the divider.
      const start = foreground.findIndex(d => d >= 8);
      if (start < 0) return { x, reason: 'Weak or missing line' };
      let end = start + 1;
      while (end < h && foreground[end] >= 8) end++;
      if (foreground.slice(end).some(d => d >= 8)) return { x, reason: 'Multiple candidate lines' };
      if (end - start > 4 * scale ||
          rows.slice(start, end).some(row => distance(row, rows[start]) > 6) ||
          rows.slice(0, start).some(row => distance(row, upper) > 6) ||
          rows.slice(end).some(row => distance(row, lower) > 6))
        return { x, reason: 'Multiple lines or nonuniform paint' };
      return { x, centerDevicePx: top + (start + end) / 2, thicknessDevicePx: end - start,
        contrastRgbDelta: Math.min(...foreground.slice(start, end)) };
    }
    return targets.map(target => target.reason ? [] : target.sides.map(({ box, strips }) =>
      strips.map(strip => ({ ...scan(strip, box.bottom), nearSeam: strip.nearSeam }))));
  } finally { image.close(); }
}

function summarize(strips, scale) {
  const runs = strips.filter(s => s.centerDevicePx !== undefined);
  if (strips.some(s => s.reason === 'Multiple candidate lines'))
    return { strips, reason: 'Multiple candidate lines within a strip' };
  const weak = runs.filter(s => s.contrastRgbDelta >= 20).length < 3;
  if (runs.length < (weak ? 4 : 3) || !runs.some(s => s.nearSeam))
    return { strips, reason: 'Insufficient agreeing strips near the seam' };
  const { centerDevicePx, thicknessDevicePx } = runs[0];
  if (runs.some(s => s.centerDevicePx !== centerDevicePx || s.thicknessDevicePx !== thicknessDevicePx))
    return { strips, reason: 'Strips disagree on line position or thickness' };
  return { strips, weak, centerDevicePx, thicknessDevicePx, centerCssPx: centerDevicePx / scale,
    thicknessCssPx: thicknessDevicePx / scale };
}

export async function measurePaintedEdges(page, pairs) {
  const observations = [], findings = [], gaps = [];
  if (!pairs.length) return { observations, findings, gaps };
  const geometry = await page.evaluate(locatePairs, pairs);
  const { targets, deviceScaleFactor } = geometry;
  let samples = [];
  if (targets.some(t => !t.reason)) {
    const png = await page.screenshot({ type: 'png', fullPage: false, scale: 'device' });
    const decoder = await page.context().browser().newPage();
    try { samples = await decoder.evaluate(sampleImage, { ...geometry, png: png.toString('base64') }); }
    finally { await decoder.close(); }
  }
  for (const [i, target] of targets.entries()) {
    const sides = (samples[i] ?? []).map(strips => summarize(strips, deviceScaleFactor));
    const reason = target.reason ?? sides.find(s => s.reason)?.reason;
    const offsetCssPx = reason ? null : sides[1].centerCssPx - sides[0].centerCssPx;
    const thicknessDeltaCssPx = reason ? null : sides[1].thicknessCssPx - sides[0].thicknessCssPx;
    let status = 'aligned';
    if (reason) status = 'inconclusive';
    else if (offsetCssPx !== 0) status = 'offset';
    else if (thicknessDeltaCssPx !== 0) status = 'thickness-mismatch';
    const borderline = status !== 'aligned' && Math.max(Math.abs(offsetCssPx), Math.abs(thicknessDeltaCssPx)) <= 1;
    const needsConfirmation = !reason && deviceScaleFactor < 2 && (borderline || sides.some(s => s.weak));
    const measurements = { deviceScaleFactor, status, offsetCssPx, thicknessDeltaCssPx,
      thicknesses: sides.map(s => s.thicknessCssPx ?? null), boxes: target.sides.map(s => s.box ?? null), sides };
    const entry = { rule, selectors: target.selectors, status, needsConfirmation, measurements,
      passes: reason || needsConfirmation ? null : status === 'aligned' };
    observations.push(entry);
    if (reason) gaps.push({ rule, selectors: target.selectors, reason });
    if (entry.passes === false) findings.push({ ...entry, proposal: 'Match the position and thickness of the adjacent dividers.' });
  }
  return { observations, findings, gaps };
}
