<p align="center"><img src="brand/logo.png" alt="Holz Cross-stack mark" width="80" height="80"></p>
<h1 align="center">holz-ui</h1>
<p align="center">The agentic UI framework for consistent iteration.</p>

When three screens solve the same task three different ways, lay them side by side.
Choose the treatment that fits, keep exceptions where they make sense, and give the next agent a working example.

## Install for your account

```sh
npm exec --yes --package=github:MrStrenggeheim/holz-ui#v0.2.0 -- holz install
```

This installs the CLI and agent skill for your user account.
It requires Node 24 and read access to this repository.

<details>
<summary>Try one task without a persistent install</summary>

```sh
npm exec --yes --package=github:MrStrenggeheim/holz-ui#v0.2.0 -- holz guide "simplify this toolbar" --text
```

</details>

## From first sketch to next feature

| Step | Command | In practice |
| --- | --- | --- |
| Get design guidance | `holz guide "simplify this toolbar"` | Find principles and checks for the task at hand. |
| Compare directions | `holz concept editor compact.html spacious.html` | See two or three designs with the same content and choose one. |
| Resolve inconsistencies | `holz review` | Compare real usages side by side. Use a choice once, remember it personally, or adopt it for a project. |
| Start project memory | `holz init` | Give the repository a shared record of components, rules, and approved screens. |
| Reuse a decision | `holz context "edit a saved component"` | Retrieve the component, its implementation, and the reasoning behind its treatment. |
| Verify the change | `holz check --visual --a11y --run` | Check rendered treatments, accessibility, and configured interaction tests. |

![Three Save buttons, with their current styles on the left and a shared clay treatment previewed on the right](docs/walkthrough/save-comparison.png)

[Design workflow](docs/workflow.md) · [Illustrated Save-button walkthrough](docs/walkthrough/README.md)

<details>
<summary>More commands and setup details</summary>

- **First use.** Guidance and visual review work immediately. Static HTML discovery uses Python 3. Rendering uses Playwright and Chromium. [First-use guide](docs/anywhere.md)
- **Audit an app.** Use `holz audit --source` for a quick inventory or `holz review --route http://localhost:3000` for a running page. Try `holz demo DIR` for a sample project.
- **Check while editing.** Run `holz check --changed` for quick checks or pass a one-off decision to `holz check --decision -` on stdin.
- **Maintain references.** Capture with `holz snapshot ID`, inspect with `holz compare`, then accept with `holz approve ID HASH`. Browse approved screens with `holz gallery`.
- **Manage records.** Start from a brief with `holz init --spec brief.md`. Use `inventory`, `put`, and `tokens` to populate the registry, `list` and `get` to browse it, and `prefer` to reuse an adopted choice across projects.
- **Connect an agent.** Check discovery with `holz doctor` or serve tools over stdio with `holz mcp`. [Installation guide](docs/install.md)

</details>

## What carries forward

- **Design kit.** Version components, styles, themes, and rules alongside the code. Import design tokens with their aliases intact. [Record model](docs/model.md) · [Tokens](docs/tokens.md)
- **Reference gallery.** Revisit an approved screen by state or theme. Overlay a new capture and inspect what moved before accepting it. [Gallery guide](docs/references.md)
- **Agent workflow.** File-based agents can read the portable skill directly. Shell and MCP clients can retrieve guidance, open visual reviews, and verify decisions. Optional Claude Code hooks automate retrieval and post-edit checks. [Integration guide](docs/install.md) · [Checks](docs/check.md)
- **Rulebook.** Browse 21 sourced design guidelines with examples, counterexamples, and limits on where each applies. [Rules and sources](docs/sources.md)

*Three stacked timbers give Holz its mark. The name nods to Arno Holz and his formula for art, Kunst = Natur − x.*
