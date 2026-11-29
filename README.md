<p align="center"><img src="brand/logo.png" alt="Holz Cross-stack mark" width="80" height="80"></p>
<h1 align="center">holz-ui</h1>
<p align="center">Give your coding agent UI/UX guidance, compare design options visually, and reuse the decisions you approve.</p>

## Install for your account

```sh
npm exec --yes --package=github:MrStrenggeheim/holz-ui#v0.2.0 -- holz install
```

Requires Node 24 and read access to this repository.
[Try a single task without installing](docs/anywhere.md#three-entry-points)

## How it works

Suppose every toolbar action is equally prominent, and the primary action is hard to find.

| Step | Command | In practice |
| --- | --- | --- |
| Identify the primary action | `holz guide "simplify this toolbar" --text` | Use the task and its most frequent action to decide what deserves a visible label. |
| Compare two layouts | `holz concept toolbar compact.html expanded.html` | Have your agent render both options with the same controls. Pick the layout that makes the primary action easiest to find. |
| Implement the choice | Your editor or coding agent | Apply the selected layout to the shared toolbar component. Keep secondary actions reachable by keyboard. |
| Verify the result | `holz check --a11y --route http://localhost:3000/editor` | Scan the running editor for accessibility issues, then tab through the toolbar and try its secondary actions. |

## Choose what Holz remembers

- **Use once.** Apply the choice to the current task. Your agent receives a decision it can verify.
- **For me.** Save a personal preference that can guide the same decision in another project.
- **For this project.** Keep the decision, its scope, and exceptions in the repository for the next contributor. Run `holz init` or initialize when you approve the choice.

## Documentation

[CLI reference](docs/cli.md) · [Agent integration](docs/install.md) · [Design kit](docs/model.md) · [Reference gallery](docs/references.md) · [Rulebook and sources](docs/sources.md)
