# Local design review

Run `holz review` in the project and open the printed loopback URL.
Compare up to three actual variants at once and use the options menu to reach additional variants.
Select a variant to preview its captured appearance on each included usage.
The Original column shows the read-only screenshot when supplied, or a specimen using the original variant’s styles.
The preview uses the usage label and supported appearance properties.

Choose selected usages or project-wide scope, including future instances of the same role.
Unchecked usages in project-wide scope become explicit exceptions.
Choose adoption, an exception, or deferral, optionally select reasons, and inspect the exact impact before confirming.
Confirmation writes review records and leaves application source untouched.

Use `holz concept ID A.html B.html` to compare rendered directions.
Approving a direction verifies the bytes against the variant’s SHA-256, copies the PNG to `.holz/references/<hash>.png`, and links the decision to a reference containing its fixture, hash, and image path.
Deferring records the choice without promoting an image.
Run `holz gallery` to view decisions and references after restarting or clearing the capture cache.

## JavaScript API

`await serve(root, auditResult, {port = 0, gallery = false} = {})` returns `{server, url}`.
Import it from `lib/review.mjs`.
The HTTP server listens on IPv4 loopback and keeps the process alive until `server.close()`.
A port of zero allocates an available port.
Gallery mode adds `/#gallery` to the returned URL.
The supplied audit is a snapshot for the session; restart review after re-auditing source.

| Endpoint | Contract |
| --- | --- |
| GET /api/state | Returns groups, records, reason chips, revision, and a per-server write token. Each usage has a group-local numeric index and an optional opaque image URL. |
| POST /api/decisions | Requires matching Origin, JSON content type, and X-Review-Token. Returns the stored decision with status 201. |
| GET /images/:index | Serves a declared capture confined to the project cache. |
| GET /references/:id | Serves an eligible stored reference through its opaque thumbnail URL. |

A confirmation request uses the revision and usage indexes from the same state response.

```json
{
  "revision": "<revision>",
  "groupId": "<group>",
  "variantId": "<variant>",
  "action": "adopt",
  "scopeMode": "project",
  "scope": [0, 2],
  "why": ["Consistency"]
}
```

Actions are `adopt`, `exception`, and `defer`.
Scope modes are `selected` (default), `project`, and `concept`.
Concept scope contains only the chosen fixture’s usage index.
Persisted decisions include `id`, `type`, `title`, `groupId`, `role`, `variantId`, `styles`, `action`, `scopeMode`, `includesFuture`, `scope`, `exceptions`, `why`, and `createdAt`.
The server resolves scope indexes to original file, line, label, and available stable identifiers such as selector and key.
Project-wide decisions store excluded usage locations in `exceptions`.

Review servers serialize confirmations for the same project and recheck the revision immediately before writing.
A stale confirmation returns HTTP 409; review the refreshed impact before confirming again.
Invalid choices return 400 and unauthorized requests return 403.
Only local raster evidence is served, and reference thumbnails require a direct PNG filename under `.holz/references/`.

## Verification

Run `node --test tests/review.test.mjs` with Node 24 or newer.
The Playwright test runs when the optional package is installed.
It also accepts `HOLZ_PLAYWRIGHT` for the driver module path and `CHROMIUM_EXECUTABLE` for an installed Chromium executable.
