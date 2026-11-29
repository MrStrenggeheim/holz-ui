# Design workflow

Start with `holz guide "simplify this toolbar" --text` in any directory.
Run `holz init` when you want to keep shared project decisions.

| When | Action | Outcome |
| --- | --- | --- |
| Starting from a specification | Render two or three alternatives on the same content and run `holz concept`. | An explicit choice of design direction |
| Reviewing an existing UI | Run `holz audit` to find differences and `holz review` to see their impact. | A treatment and its scope |
| Implementing a change | Retrieve guidance with `holz context` and edit the affected source. | Consistent behavior across the intended usages |
| Verifying the result | Run `holz check --visual --a11y --run` for a configured project. | Visual, accessibility, and scenario findings |
| Maintaining references | Capture a screen with `holz snapshot ID`, inspect it with `holz compare`, and approve the reviewed hash. | A reproducible baseline |

Choose **Use this once**, **Remember for me**, or **Adopt for this project**.
A one-off choice returns a receipt that the agent can verify during the task.

[Follow the Save-button example](walkthrough/README.md) · [Explore the sources](sources.md)
