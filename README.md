<picture><source media="(prefers-color-scheme: dark)" srcset="brand/wordmark-reverse.svg"><img src="brand/wordmark.svg" width="220" alt="holz-ui"></picture>

# The agentic UI framework for consistent iteration

Holz shows where the same component has acquired different treatments, lets you choose visually, and gives the next agent a searchable record of that choice.

[Visual workflow report](docs/workflow.md) · [Illustrated Save-button walkthrough](docs/walkthrough/README.md) · [Default rules and their sources](docs/sources.md) · [Brand assets](brand/)

## Try the actual loop

Requires Node 24 and Python 3 for static HTML discovery.
For visual analysis, install the Chromium build associated with Playwright.
From a checkout:

```sh
gh repo clone MrStrenggeheim/holz-ui
cd holz-ui
npm ci
npx playwright install chromium
npm link
holz demo /tmp/holz-workbench
cd /tmp/holz-workbench
holz review
```

Open the printed loopback URL.
The workbench has three Save controls.
Choose a treatment, inspect the proposed appearance across the three usages, optionally choose a reason, then confirm its scope.
In another terminal in the same demo directory:

```sh
holz context "save control"
holz check --visual
```

The visual check reports the remaining mismatches.
Ask the coding agent to implement the recorded choice, then rerun the check.
For an explicit baseline, run `holz snapshot workbench-reference`, inspect its PNG, then run `holz approve workbench-reference HASH` with the hash from the capture.

## Install in your own project

| Scope | Command | Result |
|---|---|---|
| Per project | `npm install -D github:MrStrenggeheim/holz-ui#v0.1.0`, then `npx playwright install chromium` and `npx holz init --agent` | Version-pinned CLI, shared registry and agent entry instructions |
| Per user | From the checkout, run `npm ci`, `npx playwright install chromium`, `npm link`, then `holz init --user --agent` | Shell command, XDG defaults and user skill links for compatible Codex and Claude installations |
| Existing application | In its root, run `holz init --agent` | Seed rules, discover static component roles, install scoped agent instructions; configure routes for a dynamic app |
| New specification | `holz init --agent --spec brief.md` | Draft concept and initial rulebook. Render candidate fixtures and open a visual choice with `holz concept direction a.html b.html` |
| Personal taste | `holz prefer DECISION_ID`, then `holz init --preferences` in a project | Explicitly import a personal guideline without inheriting another project's file paths |

For a project-local install prefix commands with `npx`. On Linux the browser may also require system libraries. Playwright provides `npx playwright install --with-deps chromium` for that environment.

## What runs when

| Trigger | Action | Durable change |
|---|---|---|
| First setup | Initialize and inventory observable roles. For scripted UIs, configure live routes. | Project config, starter rules, observed component records |
| Before an edit | Agent calls `holz context "intent"`. Expand a result with `holz get ID`. | Search index refreshes from changed records |
| Comparing usages | `holz audit` groups comparable roles and styles. `holz review` adds captures, scoped choices, exceptions and impact preview. | Confirmation saves a decision. The coding agent applies it at the shared implementation |
| Choosing a concept | `holz concept ID A.html B.html [C.html]` | Chosen direction, linked reference and approved PNG |
| During iteration | `holz check --changed` on edit. Use `holz check --visual --a11y --run` for the full pass. | Findings, visual reference candidates and native scenario exit results |
| Maintaining examples | `holz snapshot ID`, `holz compare`, then `holz approve ID SHA256` | Reviewed PNG enters the reference collection |
| Browsing history | `holz gallery` | Opens approved reference images and recorded decisions |

## Components

| Subsystem | Implementation | Details |
|---|---|---|
| Registry and retrieval | Versioned JSON with stable IDs, DTCG theme import, SQLite FTS and one-hop links | [Store](docs/store.md) · [Model](docs/model.md) · [Tokens](docs/tokens.md) |
| Drift discovery | Static HTML parser, Chromium computed styles, project routes, dependency-aware cache | [Audit](docs/audit.md) |
| Visual decisions | Local review server, source captures, treatment previews, explicit scope and impact confirmation | [Review](docs/review.md) |
| Reference comparison | Scriptable fixture states, screenshot comparison, hash-bound approval | [References](docs/references.md) |
| Enforcement | Link and source checks, approved treatments, reference images, native project commands | [Checks and hooks](docs/check.md) |
| Agent adapters | Portable skill, project instructions, Claude Code plugin with prompt and edit hooks, Git hook example | [Integration](integration/) |
| Rulebook and identity | Original do/don't records with applicability and evidence, woodcut h, light and dark assets | [Sources](docs/sources.md) · [Brand](brand/) |

### Storage

Commit `holz.config.json`, `.holz/records/*.json` and approved `.holz/references/*.png`.
Each reference can identify fixture, viewport, theme, state and interaction steps.
The search index and candidate images are rebuildable local files.
The user config is `$XDG_CONFIG_HOME/holz-ui/config.json` or `~/.config/holz-ui/config.json`.

### Project boundaries

Automatic rendering currently covers static HTML/CSS and running web routes, including JavaScript-rendered applications.
Tags such as `data-holz-role="save"` make semantic grouping more precise.
A native app can use the registry and its own scenario commands; automatic native control discovery requires a platform adapter.
The visual picker previews a treatment on comparable labels and preserves captured originals.
The final rendered application and its task tests establish whether the chosen implementation works.
The 21 starter rules supply review guidance with stated scope. Executable project checks are registered separately.

### Brand

*Holz* is German for wood. The cut-out **h** in a block is an homage to Arno Holz’s *Kunst = Natur − x*.

### Agent installation

`holz init --agent` adds one marked entry to project instructions and installs the workflow under `.holz/agent.md`.
To install user-level skill discovery links, run `holz init --user --agent`.
The Claude adapter also supports automatic retrieval and post-edit checks; from a project initialized by Holz, launch `claude --plugin-dir /path/to/holz-ui/integration/claude`.
Consult [Claude Code’s plugin reference](https://code.claude.com/docs/en/plugins-reference) for host configuration.
