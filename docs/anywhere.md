# Using Holz anywhere

The CLI can read bundled design guidance and compare visual alternatives directly from a scratch directory.
Node 24 runs the CLI and its text guidance.
Static HTML inventory also uses Python 3.
Visual comparison needs Playwright and a compatible Chromium installation.
Agents with file access can read the [portable method](../integration/skills/holz-ui/SKILL.md) directly.

## Three entry points

| Situation | Entry | Result |
|---|---|---|
| One task | `holz guide "simplify a toolbar"` | Relevant design steps, rules and verification guidance |
| Regular use | `holz install` | User-level CLI and agent discovery |
| Shared project | `holz init` in the target repo | Versioned components, rules, decisions and references |

Package-runner example for accounts with read access to the private GitHub repository:

```sh
npm exec --yes --package=github:MrStrenggeheim/holz-ui#v0.3.1 -- holz guide "simplify a toolbar"
```

Use the same prefix with `holz install` for regular use.
A repository dependency can also expose the CLI through `npx holz`.
The CLI searches upward from the working directory or `--root DIR` for an initialized project.
Use `holz init --no-agent` when the repo already has its own instruction routing.

## Where guidance comes from

| | No user preference | User has chosen a preference |
|---|---|---|
| Scratch directory | Bundled design method and rulebook | Bundled guidance plus applicable preferences |
| Initialized project | Bundled guidance plus the project's decisions and evidence | Project decisions govern their scope and personal preferences inform remaining choices |

`holz guide` and `holz context` retrieve relevant records with their origin.
A project-level exception can leave a particular usage unchanged.
Accessibility requirements keep their source and applicability when a style preference is present.
User configuration lives in the XDG configuration directory and project settings in `holz.config.json`.
Configuration overrides merge by top-level key.
Preference retrieval is live, so a second project can use an explicit personal choice immediately.

## A visual choice without setup

1. From the directory containing an interface, run `holz review`. For a scripted app, pass a running page with `--route http://localhost:3000/editor`.
2. Compare the captured usages. Select a treatment and inspect which usages it affects. For authored alternatives, run `holz concept toolbar compact.html expanded.html`.
3. Choose the lifetime. **Use this once** returns a session decision. **Remember for me** also saves a transferable guideline. **Adopt for this project** saves the scoped decision and asks to initialize the target if needed.
4. The review CLI prints the local URL followed by a JSON line for each confirmed decision. The agent uses the decision to edit the actual source.
5. Pass the JSON decision line on stdin to `holz check --decision -` to check the rendered result, including in an uninitialized directory. For a live page, pass the same `--route` used for review.

The first-use review stores disposable captures in a private temporary directory.
Closing the CLI normally cleans the session directory.
Approved project references and decisions use the project's own registry.
User preferences store transferable guidance and project records retain usage locations.

## Using another harness

A file reader can follow the portable skill.
Shell-capable agents can run the CLI and consume its JSON.
For a tool-oriented harness, use `holz mcp` as the command for a local stdio server.
Host discovery and hook support vary. [Installation and discovery](install.md)

Use `holz guide "clarify the primary action" --text` for readable guidance in a terminal.
The default JSON includes origin, scope, applicable method steps and evidence.
For a tool-only harness, pass a returned receipt directly to the MCP `check` tool's `decision` argument.
