<p align="center"><img src="brand/logo.png" alt="Holz Cross-stack mark" width="80" height="80"></p>
<h1 align="center">holz-ui</h1>
<p align="center">An agent-first UI/UX design framework.</p>

A coding agent can use the Holz design skill from its first task.
It starts with what someone needs to accomplish, uses design principles to choose the layout and interaction, then renders the result and tries the task.
The skill covers flows, visual hierarchy, typography, spacing, accessibility, and recovery when something goes wrong.

## Review the component family first

Start with the reported instance, identify its shared component and inspect how it composes with its containers and content.
Compare its other callers at equivalent states, including different placements, empty content and overflow.
Establish which layer owns spacing, scrolling, alignment and feedback before proposing a change.
Verify the shared treatment across callers and record intentional exceptions.
The `familyReview` in the audit report surfaces peer differences and hosting locations; `--evidence` includes the measured members.

## Install for your account

```sh
npm exec --yes --package=github:MrStrenggeheim/holz-ui#v0.3.0 -- holz install
```

Requires Node 24 and read access to this repository.
[Try a single task without installing](docs/anywhere.md#three-entry-points)

## How an agent makes a design decision

Suppose a writer wants to publish a draft, but **Publish** is one of nine equally prominent toolbar buttons.

| Step | Command | In practice |
| --- | --- | --- |
| Understand the task | `holz guide "toolbar hierarchy" --text` | The agent traces the route from editing to publication and identifies which actions the writer needs along the way. |
| Choose a treatment | `holz context "toolbar actions"` | It gives Publish a visible label, groups related editing tools, and checks how other editors in the app handle secondary actions. |
| Build the interaction | Agent edits the toolbar | It reuses the shared controls and makes the overflow menu return focus to its trigger when dismissed. |
| Verify the decision | `holz check --a11y --route http://localhost:3000/editor` | It runs an accessibility scan, renders the narrow layout, and uses the keyboard to reach Publish and dismiss the menu. |

## When you want a say

For an existing app, start its normal server and run `holz init --route LANDING_URL --route POPULATED_URL`.
Read the measured relationships and coverage gaps with `holz refactor`.
Choose one finding and its scope before changing the app.
An exception preserves an intentional difference, and a deferral leaves a decision for later.
The [existing-app workflow](docs/workflow.md) explains how to verify the result.

If two layouts serve the task equally well, your agent can show them side by side with `holz concept`.
For an existing interface, `holz review` lets you compare variations already in use.
Use your choice once, save it as a personal preference, or adopt it for a project with `holz init`.

## Documentation

[Design skill](integration/skills/holz-ui/SKILL.md) · [Rulebook and sources](docs/sources.md) · [CLI reference](docs/cli.md) · [Agent integration](docs/install.md) · [Design kit](docs/model.md) · [Reference gallery](docs/references.md)
