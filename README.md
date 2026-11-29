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

| Step | In practice |
| --- | --- |
| **Set a direction** | Start with a product brief or inventory an existing UI. Compare up to three rendered concepts and approve a reference screen. |
| **Review inconsistencies** | See variations of the same component together. Preview your choice across usages, then select where it applies. |
| **Build on past decisions** | An agent searches by task and finds the component, its source, the relevant rules, and the reason behind a choice. |
| **Check the change** | Run quick checks as you edit. Before handoff, compare screenshots, scan for accessibility issues, and run the project’s interaction tests. |

[Design workflow](docs/workflow.md) · [Save-button walkthrough](docs/walkthrough/README.md)

## Common commands

| When you want to… | Run |
| --- | --- |
| Get a second opinion on a design | `holz guide "review the hierarchy of this form"` |
| Choose between rendered alternatives | `holz concept editor compact.html spacious.html` |
| Compare inconsistent controls | `holz review` or `holz review --route http://localhost:3000` |
| Find existing decisions before an edit | `holz context "edit a saved component"` |
| Give a project shared design memory | `holz init` in its repository |

Guidance, audits, and visual choices work before project initialization.
Use a choice once, remember it across projects, or adopt it for specific project usages.
Static HTML discovery uses Python 3.
Visual commands use Playwright and Chromium.
[First-use walkthrough](docs/anywhere.md) · [Install and agent discovery](docs/install.md)

<details>
<summary>Explore the rest of the CLI</summary>

| Task | Commands |
| --- | --- |
| Inspect drift or try a sample | `holz audit --source`, `holz audit --render`, `holz demo DIR` |
| Verify the implementation | `holz check --changed`, `holz check --visual --a11y --run`, or `holz check --decision -` with a one-off review receipt on stdin |
| Maintain reference screens | `holz snapshot ID`, `holz compare`, `holz approve ID HASH`, `holz gallery` |
| Build the project registry | `holz init --spec brief.md`, `holz inventory`, `holz put FILE`, `holz tokens FILE THEME_ID` |
| Look up or reuse a record | `holz list TYPE`, `holz get ID`, `holz prefer ID` |
| Connect an agent | `holz doctor` checks discovery. `holz mcp` serves tools over stdio. |

</details>

## What carries forward

- **Design kit.** Version components, styles, themes, and rules alongside the code. Import design tokens with their aliases intact. [Record model](docs/model.md) · [Tokens](docs/tokens.md)
- **Reference gallery.** Revisit an approved screen by state or theme. Overlay a new capture and inspect what moved before accepting it. [Gallery guide](docs/references.md)
- **Agent workflow.** File-based agents can read the portable skill directly. Shell and MCP clients can retrieve guidance, open visual reviews, and verify decisions. Optional Claude Code hooks automate retrieval and post-edit checks. [Integration guide](docs/install.md) · [Checks](docs/check.md)
- **Rulebook.** Browse 21 sourced design guidelines with examples, counterexamples, and limits on where each applies. [Rules and sources](docs/sources.md)

*Three stacked timbers give Holz its mark. The name nods to Arno Holz and his formula for art, Kunst = Natur − x.*
