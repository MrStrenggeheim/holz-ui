# Install Holz for your account

Install the release with Node.js 24 or later.

```sh
npm exec --yes --package=github:MrStrenggeheim/holz-ui#v0.3.0 -- holz install
```

From an already fetched checkout or unpacked package, use the same installer directly.

```sh
node ./bin/holz.mjs install
```

The installer copies the package and its installed runtime dependencies into a release directory under `~/.local/share/holz-ui/releases/`.
The CLI, skills and hooks use the `current` link in that directory's parent.
Running the installer from a newer package prepares the complete release before atomically switching that link.
Identical contents share a release.
Older releases remain available to running processes.
The fetched package and npm cache can then be removed.
Browser-backed commands also need Playwright and Chromium as described in the [quick start](../README.md).

| Entry | Location | When installed |
| --- | --- | --- |
| CLI | `~/.local/bin/holz` | Always |
| File-based skill and supporting references | `~/.agents/skills/holz-ui/` | Always |
| Claude skill link | `$CLAUDE_CONFIG_DIR/skills/holz-ui` (default `~/.claude/skills/holz-ui`) | Claude configuration directory exists |
| Bundled Claude hooks plugin | `$CLAUDE_CONFIG_DIR/skills/holz-ui-hooks` | Explicit opt-in on a supported Claude installation |

Run `~/.local/bin/holz doctor` to inspect link status, the first executable named `holz` on PATH, and detected Codex and Claude configuration roots.
Codex reads the canonical skill directory.
If the shell cannot find the installed command, use the absolute path or add its directory to the current shell.

```sh
export PATH="$HOME/.local/bin:$PATH"
holz doctor
```

Repeat the installer after adding a harness.
An existing file, unrelated link, or broken link at a requested destination stops installation and reports the path.
Inspect the reported entry before relocating it.
To uninstall, remove the installed symlinks listed by the doctor and the Holz runtime directory under `~/.local/share/`.

## Claude hooks

To register the bundled prompt and post-edit hooks, run the installer with explicit opt-in.

```sh
node ./bin/holz.mjs install --claude-plugin
claude plugin details holz-ui@skills-dir
```

Registration requires a detected Claude configuration directory and a Claude CLI advertising skills-directory plugin support.
For one session, pass the package's plugin directory directly to Claude Code.
See the [Claude plugin overview](https://code.claude.com/docs/en/plugins/overview).

```sh
claude --plugin-dir "$PWD/integration/claude"
```

The hooks run in projects with `holz.config.json`.
A prompt retrieves scoped context, and an edit to a supported file triggers `holz check --changed`.

## MCP over stdio

Configure your harness to launch the executable reported by `doctor().cli.path` with arguments `["mcp", "--root", "/absolute/project"]`.
For clients using `mcpServers`, replace both sample paths below.

```json
{
  "mcpServers": {
    "holz-ui": {
      "command": "/home/you/.local/bin/holz",
      "args": ["mcp", "--root", "/absolute/project"]
    }
  }
}
```

The server exchanges newline-delimited JSON-RPC messages over stdio and negotiates MCP versions from 2024-11-05 through 2025-11-25.
After initialization, use `tools/list` for the schemas and `tools/call` with the tool name and arguments.
See the [MCP lifecycle](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle).

| Tool | Arguments | Result in `content[0].text` |
| --- | --- | --- |
| `guide`, `context` | `task`, optional `limit` | Matching methods and guidance |
| `audit` | Optional `source`, `render`, `all`, `routes` | Audit report |
| `review` | Optional `routes` | `{sessionId, url, cursor}` |
| `concept` | `id`, `files` (two or three project-relative HTML paths) | `{sessionId, url, cursor}` |
| `decisions` | `sessionId`, optional numeric `cursor` | `{status, decisions, cursor}` |
| `check` | Optional `decision`, `changed`, `visual`, `a11y`, `run`, `routes` | Verification report with `ok` and findings |
| `close_review` | `sessionId` | `{closed:true}` |

Each CLI-backed tool also accepts a directory override in `root`.
Results contain JSON text.
A completed check can report `ok:false` with actionable findings.
Command failures return MCP tool results with `isError:true`.

1. Call `review` or `concept` and give the user its loopback URL on the machine running Holz.
2. Call `decisions` with the returned session ID and cursor.
   An empty list with `status:"open"` means no further choice has arrived.
3. Pass a returned adopted receipt as `check.decision` and use the new cursor for subsequent polls.
4. Call `close_review` when finished.
   Disconnecting stdin or terminating the MCP process closes its remaining review servers.

## JavaScript API

`lib/install.mjs` exports synchronous `installUser({home, env, claudePlugin} = {})` and read-only `doctor({home, env} = {})`.
Both return `{runtime, cli, skill, codex, claude}`.
With no overrides they use the current account, process environment, and the opt-in value `HOLZ_CLAUDE_PLUGIN=1`.

`lib/mcp.mjs` exports `serveMcp(root = process.cwd())` and `runMcp({root, input, output} = {})`.
Both return a promise that resolves after the input closes and child processes exit.
Pass Node readable and writable streams to embed the transport.
