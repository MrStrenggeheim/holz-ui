---
name: holz-ui
description: Retrieve project UI decisions before editing, audit rendered components, compare visual alternatives and verify scoped changes using the project's holz CLI.
---

# Work with the project design concept

1. Read holz.config.json. Start each UI task with `holz context "<user intent, filenames or role>"`. Follow linked source locations and use the most specific approved decision. Treat an observed rendering as evidence, not approval.
2. Identify one journey with observable success and recovery. Find its shared component and closest approved reference. For an existing app, run `holz audit` to see grouped differences. For a new spec, render candidate screens on the same realistic content before choosing.
3. When a reusable visual choice is unresolved, use `holz review`. Give the user comparable visual alternatives. Preserve the user's exact scope and exceptions. A reason is optional. Never infer a personal preference from a single screen choice.
4. Read the resulting decision through `holz context` or `holz list decision`. Implement the chosen treatment at shared source callers. Update affected components and task records with `holz put record.json`. If a decision has exceptions, preserve them.
5. Run `holz check --changed` while editing, then `holz check --visual --run` before handoff. Compare captured reference states with `holz snapshot ID`. If evidence changes, submit the before/after and request acceptance before `holz approve ID`.
6. Link reusable concepts, tokens, themes, styles, components, references and scenarios by stable record ID. Record rationale once. Report verified behavior and unresolved judgment calls.
