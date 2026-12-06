<p align="center"><img src="brand/logo.png" alt="Holz Cross-stack mark" width="80" height="80"></p>
<h1 align="center">holz-ui</h1>

<p align="center">An agent-first UI/UX design framework.</p>

A coding agent can use Holz for an ad hoc UI task, from figuring out what a user needs to checking the result in a browser.
The skill covers navigation, layout, visual hierarchy, typography, spacing, accessibility and recovery when an action fails.

Initialize Holz in a project to keep its design specification, decisions and rules together in a lightweight, portable form.
For an existing app, Holz helps the agent turn the interface already in use into a specification you can review and refactor against.

## Installation

```sh
npm exec --yes --package=github:MrStrenggeheim/holz-ui#v0.3.1 -- holz install
```

Requires Node.js 24 or later.
[Try a single task without installing](docs/anywhere.md#three-entry-points)

## Quickstart

Suppose you maintain a blogging app. A writer asks, “How do I put this article online?” 
You ask your coding agent to make the ** Publish ** button easy to find while keeping the editing tools within reach.

For this example, the blogging app runs at `http://localhost:3000` with a draft open at `/editor`.

| Step | Command or action | What happens in the editor example |
| --- | --- | --- |
| 1. Initialize | `holz init --route localhost:3000/ --route localhost:3000/editor` | Holz sets up project records and measures the landing page and editor. |
| 2. Understand the task | `holz guide "toolbar hierarchy" --text` | The agent traces the writer’s last step and identifies which actions need to be visible when the draft is ready. |
| 3. Find existing choices | `holz context "primary actions"` | The agent looks for an approved primary button and rules that apply to other editors. |
| 4. Inspect the interface | `holz refactor --text` | The agent examines measured differences between toolbar controls and checks which come from their shared implementation. |
| 5. Review existing treatments | `holz review` | You compare the button styles already in use and choose which one Publish should share. |
| 6. Compare layouts | `holz concept publish inline.html overflow.html` | The agent builds two versions of the same editor. One puts **Publish** at the right end of the toolbar. The other also moves **Insert link** and **Add image** into an **Insert** menu. |
| 7. Make the edit | Agent edits the shared toolbar | The agent applies the chosen layout and checks that closing the menu returns keyboard focus to its button. |
| 8. Verify | `holz check --visual --a11y --run` | Holz checks approved visual choices, scans for accessibility problems and runs the project’s registered interaction tests. |

## How project memory works

Holz renders the running app with Playwright.
You decide whether a treatment applies to one use, the whole project or future projects.
Project decisions live in `.holz/` alongside the code, so the next agent can retrieve the rule, its scope and the check that verifies it.

## Documentation

[Design skill](integration/skills/holz-ui/SKILL.md) · [Rulebook and sources](docs/sources.md) · [CLI reference](docs/cli.md) · [Agent integration](docs/install.md) · [Design kit](docs/model.md) · [Reference gallery](docs/references.md)

## License

Holz is available for free noncommercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE).
Dependencies retain their respective licenses.
