# Comparing project references

Run these commands from the project root.

1. Run `holz snapshot ID` to capture the fixture at its recorded viewport, theme and interaction steps.
2. Run `holz compare` and open `.holz/cache/reference-gallery.html`.
3. Search by title, ID or context, or combine the comparison status, recorded state and theme filters.
4. Compare the approved image with the latest candidate side by side.
   For equal-sized PNGs, select **Overlay** and adjust **Candidate opacity** from 0% (approved) to 100% (candidate).
5. To accept the candidate, run the exact `holz approve ID SHA256` command shown in its card.
   Approval rereads the cached PNG and checks the full digest before saving the baseline.
6. Regenerate the report after capturing or approving an image.

The HTML embeds both screenshots and runs its controls locally.
Opening or sharing a copy preserves the images, project metadata and commands from generation time.
If a newer snapshot replaces a candidate, regenerate the report before approving it.

## Comparison status

| Status | Evidence on disk |
| --- | --- |
| Changed | Approved and candidate PNGs have different SHA-256 digests. |
| Matches approved | Both PNGs have the same digest. |
| Awaiting approval | A candidate exists and the record has no baseline. |
| Awaiting snapshot | The candidate file is absent. |
| Evidence issue | An image is unreadable, incomplete or linked, or the approved digest or record is inconsistent. |

The comparison measures PNG byte equality.
A byte difference can also result from encoding.
Inspect the actual images when deciding whether to accept a change.

## Node API

```js
import { referenceGallery } from './lib/reference-gallery.mjs';

const file = await referenceGallery(projectRoot);
console.log(file);
```

`referenceGallery(root): Promise<string>` returns the absolute path of the generated HTML and atomically replaces any previous report.
The generator uses Node built-ins and the existing Holz record store.
It reads `reference` records from `.holz/records/`, approved PNGs from `.holz/references/` and candidates from `.holz/cache/snapshots/<id>.png`.
It checks PNG chunk boundaries and checksums, verifies approved bytes against the record hash, and calculates each approval digest from the same candidate bytes it embeds.

The dashboard includes available fixture, state, theme, viewport, context, steps, linked record IDs and approval time.
Unspecified state is shown explicitly, and theme defaults to light as in the snapshot renderer.
The gallery reads the most recent on-disk snapshot for each ID.
Run a new snapshot to compare the fixture's current rendering.
