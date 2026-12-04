---
name: holz-ui
description: Design, implement, critique and verify interface changes using Holz task scenarios, shared components, scoped decisions and rendered evidence. Works from files alone or with the Holz CLI.
---

# Design a change someone can verify

## Start with the shared composition

Treat a visible defect as the entry point to a component family review.
Before proposing a spacing, alignment, typography, color or interaction change:

1. Identify the job, shared component, enclosing layout and content it hosts.
2. Trace the implementation to other callers. Compare examples in each host with equivalent content and state.
   Include sparse, populated and overflowing content, expanded and collapsed states, and alternate placements where applicable.
3. Inventory the implementations for this job, including each paint layer and its rest, hover, focus and drag treatments.
   Reuse the existing primitive across hosts. A different positioning or input algorithm can still use the same paint and motion.
   Distinguish the pointer hit area from the visible stroke.
   Assign responsibility. The shell can own the header, boundary and scrolling; the content can own rows and indentation.
   Identify missing space, doubled space and intentional full-bleed variants.
4. Choose a reusable contract and identify its affected callers. Show any intentional exception and the condition that requires it.
5. Apply an approved change at the owning layer and exercise another composition that uses it.

Start every existing-app review with the family evidence in `holz refactor`.
Rendered differences give the agent leads for investigation.
Use source inspection and screenshots to judge whether similar-looking instances really serve the same purpose.
A family whose members look identical can still fail when first placed in a different host.

## Initializing or refactoring an existing app

1. Start with `holz init --route LANDING --route POPULATED` and inspect the coverage.
   Include representative mobile and desktop widths, themes, and safe fixtures for menus, search and interrupted tasks.
   Name routes or states that remain unmeasured.
2. Read the `holz refactor` queue before proposing any edit.
   Compare controls sharing a job, neighboring layout bands, and nested interactions against the surrounding surface.
   Show measured values, the affected surfaces and the practical consequence.
   Check existing decisions for deliberate exceptions.
   For an intended continuous bottom seam, opt in on its route with `"paintedEdges": [["#left-header", "#right-header"]]` in `holz.config.json` under `audit.routes`.
   Run `holz refactor --evidence` to see aligned pairs, measured differences and sampling gaps.
   Holz independently replays borderline differences and readable low-contrast seams at 2× with the same viewport, theme and fixture state.
3. Use `holz refactor --capture ID` for a representative view when measurements need context.
   Compare layout alternatives at the same width, content and state using `holz concept`.
4. Ask the owner which identified scope to unify, keep as an exception or defer.
   Record their explicit choice with `holz refactor ID adopt|exception|defer`.
   Leave unanswered items open. Approval covers only the named scope.
5. Implement the accepted scope and rerun the measurement.
   Report the measured before and after, gaps and unresolved candidates.

Prefer executable relationships and real task outcomes when choosing regression coverage.
Extend the existing test for the area when a failure could break core functionality, safety or an integration contract.
Avoid assertions about UI copy, CSS literals, constants, configuration and mocks that echo their input.

1. Describe one person's starting situation, the decision they face and the result they must recognize.
   Write a second ending for an interrupted or unsuccessful attempt.
2. Inspect the current screen, its implementation and another caller of the same component.
   Record which choices the brief requires, which the project approved, and which remain open.
   For a new product, use representative content and write down assumptions.
3. Sketch the route through the task, put the deciding evidence beside the action and write the actual control labels.
   Compare alternatives on identical data, viewport and state.
   Ask for a choice only when the alternatives change the outcome or an unresolved reusable treatment.
4. Implement the smallest shared change that covers the approved callers.
   Keep names, tokens, interaction conventions and deliberate exceptions traceable to their sources.
5. Render and operate the result, interrupt it, repair failures and repeat the affected checks.
   Hand off the observed outcome, evidence and any checks still open.

## Read by task

Each file below contains a procedure, an example to exercise and a primary source.
Start with the row that matches the work and finish with verification.
Read the [rulebook](references/rules.json) for exact applicability, exceptions, examples and measurement procedures.

| Work | File |
| --- | --- |
| Journey, navigation, information architecture, comparison and dashboards | [Structure](references/structure.md) |
| Forms, copy, asynchronous actions, empty states and recovery | [Interaction](references/interaction.md) |
| Hierarchy, typography, spacing, surfaces, components and themes | [Visual system](references/visual-system.md) |
| Reflow, responsive layouts, zoom, keyboard, touch and accessibility | [Access and layout](references/access-layout.md) |
| Rendered critique, acceptance evidence and handoff | [Verification](references/verification.md) |

## Read local choices

With file access alone, follow the links above and read relevant JSON in the project's existing `.holz/records/`.
Follow record IDs in `links` to the component, scenario or approved reference.
Read a decision's action, scope, exceptions and date together.
A deferred decision leaves the choice open.
Look for explicit personal guidelines in `holz-ui/preferences/` under the absolute XDG configuration directory (normally `~/.config`).
A local exception applies only to its recorded usages.
Use applicable accessibility requirements throughout.
When a personal treatment conflicts with an approved project choice, follow the project choice within its scope and explain the difference.
A reviewed screen becomes a reusable personal preference only through an explicit choice.

## Capture a reusable correction

In an initialized project, record an explicit owner correction when it sets behavior for future edits or across usages.
Update the existing project record for the same choice when possible.
Keep one-off styling changes in the current task.

Write the expected behavior, affected scope, and any exceptions.
Link the rule to the relevant components and give each component its source file and stable selector.
Reuse the shortest existing check that proves the behavior.
If a browser test measures the behavior, link its scenario from the rule and set `"check": {"kind": "scenario", "id": "<scenario-id>"}`.
Keep the scenario's command focused and include the relevant source and test paths in its `files`.

For example, “match the dock width again” can become a rule that the zoom popup shares both horizontal edges with the navigation dock across supported widths.
Link it to the popup and dock and to the existing browser assertion that compares their bounds.

## Use an available CLI

- Run `holz guide "<task>"` or `holz context "<intent, role or file>"` before editing and `holz audit` to inspect observed differences.
- Use `holz review` for unresolved visual alternatives. Its first stdout line is the review URL. Subsequent decision lines are JSON objects with `event`, `lifetime` and `decision`.
- Retain the selected decision receipt for the current task. Pass its single JSON line on stdin to `holz check --decision -` for a visual check. Supply `--route URL` for a one-off scripted page.
- In a configured project, use `holz list decision` or `holz get ID` for full scope. Link affected records with `holz put record.json`.
- Run `holz check --changed` during implementation to verify record links and check wiring. At handoff, run `holz check --changed --run` for affected scenarios or `holz check --run` for all registered scenarios.
- Add `--visual` when verifying saved review decisions or approved baselines. Inspect the result of `holz snapshot ID` and seek acceptance of the visual difference before `holz approve ID`.
