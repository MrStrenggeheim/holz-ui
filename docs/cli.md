# CLI reference

Use `holz help` for the command list and `--root DIR` to work in a different directory.
[First-use guide](anywhere.md) · [Illustrated walkthrough](walkthrough/README.md)

| Task | Command |
| --- | --- |
| Install or inspect agent discovery | `holz install`, `holz doctor` |
| Retrieve guidance or scoped decisions | `holz guide "task" --text`, `holz context "task"` |
| Compare existing components | `holz audit --source`, `holz audit --render`, `holz review` |
| Measure an existing app and start its decision queue | `holz init --route LANDING_URL --route POPULATED_URL` |
| Inspect candidates and capture one measured scope | `holz refactor`, `holz refactor --capture ID` |
| Inspect configured painted bottom seams | `holz init --evidence`, `holz refactor --evidence` with [route selector pairs](audit.md#painted-bottom-seams) |
| Save the owner’s decision after review | `holz refactor ID adopt\|exception\|defer` |
| Review a running app | `holz review --route http://localhost:3000/editor` |
| Compare design directions | `holz concept ID A.html B.html [C.html]` |
| Verify a one-off decision | `holz check --decision -` with its JSON receipt on stdin |
| Check a project change | `holz check --changed`, `holz check --visual --a11y --run` |
| Start project memory or try a sample | `holz init`, `holz init --spec brief.md`, `holz demo DIR` |
| Inventory components and import records | `holz inventory`, `holz put FILE`, `holz tokens FILE THEME_ID` |
| Retrieve a record or promote a preference | `holz list TYPE`, `holz get ID`, `holz prefer ID` |
| Capture, compare, and approve a reference | `holz snapshot ID`, `holz compare`, `holz approve ID HASH` |
| Browse the gallery or connect a tool client | `holz gallery`, `holz mcp` |

Static HTML discovery uses Python 3.
Visual commands use Playwright and Chromium.
[Audit configuration](audit.md) · [Decision lifetimes](review.md) · [Checks and hooks](check.md) · [Design tokens](tokens.md)
