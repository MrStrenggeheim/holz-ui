# Auditing UI variants

`await audit(targetRoot, options = {})` returns `{ groups, mode, cache, warnings }`.
Import the named export from `lib/audit.mjs`.
The audit reads project configuration, HTML and local assets from `targetRoot`.
Pass `{ storageRoot }` to put cache entries and captures in a separate directory, such as a temporary review workspace.
The default storage root is `targetRoot`.
The default result contains roles with two or more variants.
Pass `includeUniform: true` to return every observed role, including roles with a single usage or a single surviving treatment.

```js
import { audit } from './lib/audit.mjs';

const result = await audit(root, { render: true, includeUniform: true });
const group = result.groups.find(g => g.id === decision.groupId);
const deviations = group?.variants
  .filter(v => v.id !== decision.variantId)
  .flatMap(v => v.usages);
```

An absent group gives `undefined` in this example and means the audit found no applicable usages.
A uniform group with a different variant ID gives every usage of that treatment.
Use the same mode, property list, viewport and routes for approval and verification.

## Static HTML and CSS

Set `sources` in `holz.config.json` to project-relative files or directories.
Directories are scanned recursively for UTF-8 `.html` and `.htm` files.
The default is `["."]`.
Static HTML indexing uses Python 3's standard-library HTML parser to locate opening tags.

The default `mode: "auto"` uses Chromium when Playwright resolves.
Holz resolves Playwright from the project root, then from nested project package manifests, then from the framework.
Source and manifest discovery skip dependency directories, symlink entries, build outputs, coverage and browser-test reports.
Set `HOLZ_PLAYWRIGHT` to the absolute path of an installed Playwright package directory to select a particular installation.
Install Chromium for that Playwright version with its `playwright install chromium` command, or point `CHROMIUM_EXECUTABLE` at a compatible installed executable.

```sh
export HOLZ_PLAYWRIGHT="$PWD/node_modules/playwright"
holz audit --root ./demo --render --json
```

With Playwright, each visible candidate in the document body contributes values from `getComputedStyle`.
Static rendering uses the project root as the web root, resolves local stylesheets, imports, images and fonts, and disables page scripts.
External resources and symlinked assets produce warnings.
Use a live route for UI that depends on scripts or a development server.

Without Playwright, auto mode returns `mode: "source"` and a warning.
Source variants compare sorted classes, authored inline style text and data attributes.
Each variant exposes those observations in `source`, with `styles: {}` and `evidence: "source"`.
Different source signatures can render identically.
Set `mode: "source"` to select this lightweight inventory explicitly.
For a one-pass scan, use `audit(targetRoot, { sourceOnly: true })`.
It scans configured source files, skips live routes and screenshots, and leaves the filesystem untouched.
Pass `cache: true` to enable incremental caching for repeated source-only scans.
Set `render: true` or `mode: "computed"` to require Chromium measurements.
A browser launch failure surfaces as an error.

## Configuring measurements

```json
{
  "sources": ["public/screens"],
  "audit": {
    "mode": "computed",
    "properties": ["background-color", "color", "padding-left", "border-top-left-radius"],
    "viewport": { "width": 1280, "height": 800 },
    "screenshots": true,
    "baseURL": "http://127.0.0.1:5173",
    "routes": [{ "path": "/editor", "waitFor": "[data-holz-role=save]" }]
  }
}
```

Options passed to `audit` override config values.
The default property list covers text, background, borders, corner radii, padding, gap, opacity and shadow.
Use CSS property names as accepted by `getComputedStyle(element).getPropertyValue(name)`.
A computed variant ID depends on its role, evidence kind, and sorted property/value pairs.
Source locations, screenshot paths and label changes do not affect computed IDs.

Live routes accept absolute HTTP(S) URLs or paths relative to `baseURL`.
The caller starts the project server.
Each route opens in a fresh browser context, runs page scripts, waits for page load, the optional visible selector and document fonts, then measures the DOM.
Set `sources: []` to audit routes alone.
The default navigation, selector and screenshot timeout is 15000 milliseconds, configurable as `timeout`.

## Relationship measurements

Set `relationships: true` to add `relationships` and `coverage` to the audit result.
Each sample has `{ route, state, viewport, theme, findings, observations, gaps }`.
Live samples identify the final absolute URL after redirects.
Static samples identify the project-relative HTML file.
Each measurement runs in a fresh context.
The first viewport and theme of each route's baseline state also supply the ordinary variant groups.
Relationship measurements always run fresh and skip per-element captures.

```js
const report = await audit(root, {
  relationships: true,
  baseURL: 'http://127.0.0.1:5173/',
  routes: [{
    path: '/fixtures/editor/42',
    state: 'populated',
    waitFor: '[data-editor-ready]',
    states: [{
      name: 'menu-open',
      steps: [{ action: 'click', selector: '#open-menu' }],
      waitFor: '#editor-menu'
    }]
  }],
  viewports: [{ width: 1280, height: 800 }, { width: 390, height: 844 }],
  themes: ['light', 'dark'],
  maxDiscoveredRoutes: 2
});
```

The landing page is `baseURL`, or the first absolute route's origin when `baseURL` is absent.
The audit also visits every configured route.
With no live routes or base URL, it measures static HTML under `sources` with scripts disabled.
Set `includeStatic: true` to measure those files alongside live routes.

Each route starts in its baseline `state` (default `default`).
Additional `states` accept a unique `name`, ordered `steps` and an optional visible `waitFor` selector.
For a desktop-only fixture such as a collapsed sidebar, set `"minWidth": 901` on its named state.
Holz runs that state at viewport widths of 901 CSS pixels and above, skipping its navigation, actions and waits on narrower screens.
Use explicit fixture controls whose actions are safe to repeat.
To simulate a failed service read, add `"readResponses":[{"path":"/api/changes","status":503}]` to a named live relationship state.
Before navigation, Holz configures that state's disposable browser to answer matching same-origin GET fetch and XMLHttpRequest calls with the given HTTP error and an empty body.
The path matches exactly and covers all query strings.
Use the state's `waitFor` selector to confirm the visible failure before measuring or capturing it.
Steps support `click`, `hover`, `focus`, `fill` and `press`.
For `fill` and `press`, supply a string `value` containing the text or Playwright key name.
Every eligible viewport and theme combination repeats each state from a fresh page load.
The defaults are the existing `viewport` and the light color scheme.
Themes select the browser's preferred color scheme.
The existing-app CLI workflow samples a desktop and a phone in both color schemes by default.
Set `viewports` and `themes` to choose a different matrix.
Use `holz refactor --evidence` to read control geometry, computed appearance, semantic states and keyboard-focus changes.
The focus walk reports controls it could reach, sampling limits and unsupported states.
Live project references with matching fixture URLs can supply previously recorded interaction steps.

### Painted bottom seams

When two adjacent surfaces should share a continuous bottom edge, add their CSS selectors to that route in `holz.config.json`.
Each pair lists the left surface first and the right surface second.
Choose unique, stable selectors for both surfaces.

```json
{
  "audit": {
    "baseURL": "http://127.0.0.1:5173",
    "routes": [{
      "path": "/editor",
      "waitFor": "#editor-ready",
      "paintedEdges": [["#sidebar-header", "#editor-header"]]
    }]
  }
}
```

Run `holz init --evidence` to initialize and measure the project, or `holz refactor --evidence` to repeat the measurement.
The selector list opts in only that route across its configured states, viewports and themes.
Omitting the list or setting it to `[]` skips painted-edge sampling.
The detector shares one viewport screenshot across all pairs before the hover and keyboard checks change the page.
A borderline difference or a low-contrast line that is consistent across the sampled strips triggers a second render, shared by the affected pairs.
Holz opens a fresh read-only browser context at 2× device scale with the same CSS viewport, theme, synthetic read responses, fixture actions and waits.

Inspect `measurements[].observations`, `findings` and `gaps` for `painted-edge-continuity`.
Measurements report the offset and stroke thicknesses in CSS pixels and the device scale factor.
A confirmed difference enters the refactor queue with the ordered selectors, route, state, viewport and theme.
A seam with matching painted centers and thicknesses supplies positive evidence for that scope.
For low-contrast paint, both renders must independently show matching centers and thicknesses to verify alignment.
Equal centers with different stroke thicknesses produce a finding.
Ambiguous double lines, unreadable seams and borderline offsets that the replay cannot confirm leave gaps.
Record an owner decision with `holz refactor ID adopt|exception|defer` and verify adopted scopes with `holz check --visual`.

The first baseline of each configured live page reports up to 64 distinct same-origin links in document order.
The combined list is in `coverage.discoveredLinks`.
`coverage.truncated` indicates that a page exceeded the link reporting limit.
`maxDiscoveredRoutes` controls how many additional linked pages the audit reads across the run (default 0, maximum 8, one hop).
Use discovery reads on fixtures where GET and HEAD are safe.
Live requests allow same-origin GET and HEAD and up to eight same-origin redirects.
Cross-origin requests, additional document navigations, writes and WebSocket connections are blocked.
Navigation, state and measurement failures appear in the affected sample's `gaps` and the remaining samples continue.

To capture one example, pass `captureScope: { route, state, viewport, theme, selectors }` using a returned sample's coordinates and the relationship's CSS selectors.
After the fixture reaches that state and every selector is visible, the audit saves a viewport PNG and sets that sample's `image` to its path relative to `storageRoot`.
Each audit attempts at most one capture.
An unmatched or unavailable capture adds a message to `coverage.gaps`.

## Reading evidence

Holz compares the painted bottom boundaries of repeated horizontal control strips and the top accents of their selected items.
This peer comparison works across separate hosts, including strips in stacked or side-by-side panes.
Candidates under `peer-strip-bottom-edge` and `peer-selected-top-edge` report device-pixel profiles.
They expose a focus-dependent boundary or an overlapping layer that hides part of a stripe even when DOM boxes have identical heights.
Exercise both focus directions in the fixture; ambiguous samples remain inconclusive.

The `shared-interaction-treatment` comparison groups resizable separators by purpose across hosts and orientations.
For other controls, use matching `data-holz-purpose` and `data-holz-part` values to identify equivalent jobs.
It compares visible paint, cross-axis stroke thickness and hover transition timing.
Transparent pointer hit areas can differ without changing the visible treatment.
The result is a scoped review candidate; check fixture state, accessibility needs and approved variants before changing an implementation.

The `labeled-control-inline-clearance` relationship measures the visible label and inline icon boxes against the inside edges of their control.
It accounts for layout, borders and writing direction, including controls that create space through centering.
An edge with one CSS pixel or less of clearance becomes a review candidate.
Check the component family to choose an appropriate inset or preserve an intentional flush treatment.
Icon-only controls and vertical writing modes are outside this measurement.

Groups have `{ id, role, variants }`.
Holz uses `data-holz-role`, `data-component` or `data-role` first, then an authored ARIA role or a recognized native role.
Other elements with class, style or data attributes group by tag.
Use the same `data-holz-role` across screens for controls that perform the same job.

Variants have `{ id, label, styles, usages, evidence }`.
Computed variants merge equal measured styles even when class names or datasets differ.
Usages have `{ file, line, label }`.
Static references identify the project-relative HTML file and one-based opening-tag line.
Live references identify the final page URL and set `line: null`.
With `screenshots: true`, a successful element capture adds `image`, a storage-relative PNG path under `.holz/cache/audit/`.
Capture failures appear in `warnings`.

`directions(targetRoot, id, fixtures, { storageRoot })` in `lib/snapshot.mjs` reads local fixtures from the target and returns storage-relative PNG paths under `.holz/cache/directions/`.
For a concept approval, take the receipt's `fixture` from the selected usage's `file` and its `variantId` from the selected variant's `id` (the SHA-256 hash of the PNG).
The CLI can verify a receipt with `scopeMode: "concept"` by capturing that fixture again and comparing the hash.
Keep temporary storage available while the review is open, including across project initialization.

## Incremental cache

Each target and static page has a separate cache entry under the storage root's `.holz/cache/audit/`.
Cache keys include HTML bytes, audit format version, renderer selection, Playwright version, viewport, properties and screenshot setting.
Rendered entries additionally validate hashes of the local resources actually requested, including nested CSS imports.
Source-only entries include the hashes of CSS files under `sources`.
A missing screenshot triggers recapture.
Check `cache.hits`, `cache.misses` and `cache.routes` to see what ran.
Live routes always run again.
Use `all: true` to refresh static entries, or `cache: false` to bypass result caching.

Give repeated controls a stable `data-holz-key` or DOM `id` when they share a label and location.
Holz uses it to keep a usage-scoped exception attached across markup changes.
