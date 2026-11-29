# Local design review

Run `holz review` in the project and open the printed loopback URL.
Compare up to three actual variants at once and use the options menu to reach additional variants.
Select a variant to preview its captured appearance on each included usage.
The Original column shows the read-only screenshot when supplied, or a specimen using the original variant’s styles.
The preview uses the usage label and supported appearance properties.

Choose selected usages or project-wide scope, including future instances of the same role.
Unchecked usages in project-wide scope become explicit exceptions.
Choose adoption, an exception, or deferral, optionally select reasons, and inspect the exact impact before confirming.
The impact dialog lets you choose how long to keep the decision.

| Lifetime | Result |
| --- | --- |
| This review only | The full decision stays in the session gallery until the server closes. |
| My future projects | An adopted treatment also becomes a personal guideline for future reviews. |
| This project | The project gallery retains the decision. If the target needs initialization, check the box beside its path before confirming. |

The CLI prints the full decision receipt for all three choices.
Usage scope controls which instances the decision covers independently of its lifetime.

Use `holz concept ID A.html B.html` to compare rendered directions.
Approving a direction verifies the PNG against the variant’s SHA-256 and links the decision to its fixture and reference.
Project approval copies the PNG to `.holz/references/<hash>.png` in the destination project.
Once and user approvals retain the verified image in the session gallery.
Deferring records the choice without promoting an image.
Run `holz gallery` to view project decisions and references after restarting or clearing the capture cache.

## JavaScript API

`await serve(root, auditResult, options = {})` returns `{server, url}`.
Import it from `lib/review.mjs`.
The HTTP server listens on IPv4 loopback and keeps the process alive until `server.close()`.
A port of zero allocates an available port.
Gallery mode adds `/#gallery` to the returned URL.
The supplied audit is a snapshot for the session.
Restart review after re-auditing source.

| Option | Contract |
| --- | --- |
| `root` (first argument) | Storage directory containing the audit captures. All snapshot reads use this root. |
| `targetRoot` | Directory under review and destination for a newly initialized project. |
| `projectRoot` | Existing project directory, or `null` when absent. |
| `remember(record)` | Saves an adopted user preference. Receives the decision ID, type, action, role, role-based title, styles, group and variant IDs, and reasons. |
| `onDecision(record, lifetime)` | Receives the full JSON decision after confirmation, including scoped locations, exceptions and any reference link. |

Supplying either root option defaults confirmations to `once`.
Omitting both preserves the legacy behavior of saving to the supplied storage root.
The state response exposes `defaultLifetime`, `projectExists`, `projectPath` and `canRemember`.
The server awaits both callbacks.

| Endpoint | Contract |
| --- | --- |
| GET /api/state | Returns groups, records, reason chips, revision, and a per-server write token. Each usage has a group-local numeric index and an optional opaque image URL. |
| POST /api/decisions | Requires matching Origin, JSON content type, and X-Review-Token. Returns the stored decision with status 201. |
| GET /images/:index | Serves a declared capture confined to the storage cache. |
| GET /references/:id | Serves an eligible stored reference through its opaque thumbnail URL. |

A confirmation request uses the revision and usage indexes from the same state response.

```json
{
  "revision": "<revision>",
  "groupId": "<group>",
  "variantId": "<variant>",
  "action": "adopt",
  "scopeMode": "project",
  "lifetime": "project",
  "initIfMissing": true,
  "scope": [0, 2],
  "why": ["Consistency"]
}
```

Actions are `adopt`, `exception`, and `defer`.
Lifetimes are `once`, `user`, and `project`.
The user lifetime requires an adoption and a configured preference writer.
Creating a project requires the literal boolean `initIfMissing: true`.
Every confirmed decision includes its `lifetime`.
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

Run `heavy-job -- node --test tests/review.test.mjs` with Node 24 or newer in the shared workspace.
The Playwright test runs when the optional package is installed.
It also accepts `HOLZ_PLAYWRIGHT` for the driver module path and `CHROMIUM_EXECUTABLE` for an installed Chromium executable.
