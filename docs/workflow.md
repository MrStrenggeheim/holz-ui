# Design workflow

Run `holz init --agent` in the project root to create its design registry.

| When | Action | Outcome |
| --- | --- | --- |
| Starting from a specification | Render two or three alternatives on the same content and run `holz concept`. | An explicit choice of design direction |
| Reviewing an existing UI | Run `holz audit` to find differences and `holz review` to see their impact. | A treatment and its scope |
| Implementing a change | Retrieve guidance with `holz context` and edit the affected source. | Consistent behavior across the intended usages |
| Verifying the result | Run `holz check --visual --a11y --run` for a configured project. | Visual, accessibility, and scenario findings |
| Maintaining references | Capture a screen with `holz snapshot ID`, inspect it with `holz compare`, and approve the reviewed hash. | A reproducible baseline |

Confirm the usages and save the decision to the project.

[Follow the Save-button example](walkthrough/README.md) · [Explore the sources](sources.md)
