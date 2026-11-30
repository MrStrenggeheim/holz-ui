# Checks and hooks

| Command | Input | Failure condition |
|---|---|---|
| `holz check --changed` | Registry links, component files, scenario wiring, Git changed paths | Missing link, source, or executable scenario, or enforced forbidden literal |
| `holz check --visual` | Rendered component usages and approved reference fixtures | Active decision violated or approved PNG digest changed |
| `holz check --a11y` | Configured fixtures and reference states | axe-core finds an applicable WCAG A or AA violation |
| `holz check --run` | Project scenario records with a command array | The command fails or times out |
| `holz snapshot ID` | One fixture at its recorded viewport, theme and interaction state | Its PNG differs from the approved digest |

Project checks can encode exact source policies.
Use a rule such as `{"id":"danger-token","type":"rule","title":"Use semantic danger","do":"Use var(--danger)","check":{"kind":"forbid-literal","literal":"#ff0000","extensions":[".css"],"exceptFiles":["tokens.css"]}}`.
Source literals are spelling checks and can also match comments.
Keep the source list focused on production code.

For an executable journey, save a record such as `{"id":"delete-recovery","type":"scenario","title":"Cancel deletion and recover focus","command":["npm","run","test:delete-recovery"],"files":["src/delete.ts"]}`.
Commands run with the current user's permissions only when the caller opts into `--run`.
Run reviewed project commands in CI.
An empty files list runs on every requested scenario pass.

For a project rule with an executable check, set `"check":{"kind":"scenario","id":"delete-recovery"}`.
The quick check verifies that the named project scenario has a command.
With `--changed --run`, Holz runs a scenario once when its declared files, its record, or a linked rule or component changes.
Use `--run` on a clean CI checkout to run all registered scenarios.

The JSON `coverage` field reports scenario runs, verified treatments and baseline comparisons.
A saved treatment with no matching rendered usage produces a warning.
A supplied review receipt with no matching displayed usage fails the check.

To wire your existing Git pre-commit hook, call the installed CLI with `holz check --changed`.
A sample is included in `integration/hooks/pre-commit`.
This checks working-tree contents; CI should run on the checked-out commit.

For Claude Code, load `integration/claude` as a local plugin.
Its prompt hook looks up four records and its post-edit hook runs a cheap check inside initialized projects.
Other agents can read the instructions installed by `holz init --agent`.
The portable skill lives at `integration/skills/holz-ui/SKILL.md`.

The repository ships a GitHub Actions verification workflow in `integration/ci/github-actions.yml`.
To enable hosted tests for the framework, a repository maintainer can install that file as `.github/workflows/test.yml`.
