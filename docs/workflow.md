# Design workflow

Start with `holz guide "simplify this toolbar" --text` in any directory.
Run `holz init` when you want to keep shared project decisions.

## Review the component family first

Start with the reported instance, identify its shared component and inspect how it composes with its containers and content.
Compare its other callers at equivalent states, including different placements, empty content and overflow.
Establish which layer owns spacing, scrolling, alignment and feedback before proposing a change.
Verify the shared treatment across callers and record intentional exceptions.
The `familyReview` in the audit report surfaces peer differences and hosting locations; `--evidence` includes the measured members.

## Existing apps

Start from the URL users normally open and include a populated page.
Run `holz init --route LANDING_URL --route POPULATED_URL` to initialize and measure.
New projects retain those routes in their config. In an existing project explicit routes apply to this invocation.
Keep durable routes and representative interaction states in `holz.config.json`.

| Phase | Evidence |
| --- | --- |
| Audited | Named routes, widths, themes and interaction states with measurements and gaps |
| Specified | An explicit adoption, exception or deferral bound to a measured scope |
| Verified | A new observation of the approved relationship with the outcome and previous measurements |

Use `holz refactor --text` for a grouped reading view, or `--evidence` for all measured relationships and control states.
Show the user the compared elements, their measurements and the proposed change.
Use `holz refactor --capture ID` for a visual example.
Compare two layout fixtures at the same size with `holz concept comparison A.html B.html --viewport 390x844`.
When the user chooses the treatment and scope, run `holz refactor ID adopt`, `exception` or `defer`.
Use `--reason "…"` to preserve the intended treatment or rationale.
Apply approved edits in the owning component and rerun `holz refactor`.
An absent measurement needs investigation before it can establish conformance.

Prefer tests that exercise a real behavior, integration or safety boundary.
A design measurement becomes a regression check when it expresses a reusable relationship, such as a child remaining distinguishable on a hovered parent.
Extend an existing test file for the area. Keep cosmetic preferences in measured project decisions.

| When | Action | Outcome |
| --- | --- | --- |
| Starting from a specification | Render two or three alternatives on the same content and run `holz concept`. | An explicit choice of design direction |
| Reviewing an existing UI | Run `holz audit` to find differences and `holz review` to see their impact. | A treatment and its scope |
| Implementing a change | Retrieve guidance with `holz context` and edit the affected source. | Consistent behavior across the intended usages |
| Receiving a reusable correction | Create or update a project rule and link its components and check. | Guidance discoverable from the next edit |
| Verifying the result | Run `holz check --changed`, then `holz check --changed --run` for affected scenarios. | Record and behavior findings |
| Maintaining references | Capture a screen with `holz snapshot ID`, inspect it with `holz compare`, and approve the reviewed hash. | A reproducible baseline |

Choose **Use this once**, **Remember for me**, or **Adopt for this project**.
A one-off choice returns a receipt that the agent can verify during the task.

## Record a correction

Capture an explicit owner correction when it sets a recurring expectation in a project with Holz initialized.
Update the existing rule when the scope matches.
Keep a one-off styling choice in the current task.
The agent decides when to capture the correction from the owner's wording and the project context.
The prompt and post-edit hooks retrieve guidance and validate existing records.

For example, the zoom popup must share both horizontal edges with the navigation dock across supported widths.
Link the rule to the two component records, with their source paths and selectors, so a later lookup for the zoom menu can retrieve it.
Set the rule's `check` to `{"kind":"scenario","id":"zoom-dock-journey"}` and link the scenario, whose command runs the existing browser test for both edges.

Run the cheap wiring check during the edit and the affected scenario at handoff.
Use `--run` without `--changed` to execute all registered scenarios.
Add `--visual` for saved treatments or approved image baselines, and `--a11y` for accessibility checks.

[Follow the Save-button example](walkthrough/README.md) · [Explore the sources](sources.md)
