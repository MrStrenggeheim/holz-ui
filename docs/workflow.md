# Design workflow

Start with `holz guide "simplify this toolbar" --text` in any directory.
Run `holz init` when you want to keep shared project decisions.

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
