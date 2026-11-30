# Holz project store

Import the synchronous API from `lib/store.mjs` on Node 24.
Each project owns its JSON records and a rebuildable SQLite FTS5 index.

| Function | Result and behavior |
| --- | --- |
| `init(root, options = {})` | Creates missing project files and returns the effective config. |
| `config(root)` | Returns a fresh object merging built-in defaults, user preferences and project settings, in increasing priority. |
| `validate(record)` | Returns the record on success and throws a `TypeError` for invalid required fields or links. |
| `put(root, record)` | Creates or replaces one complete record atomically and returns its JSON representation. |
| `list(root)` | Returns full records in ascending ID order, or an empty array for a new project. |
| `get(root, id)` | Reads one complete record by exact ID. A missing record raises `ENOENT`. |
| `context(root, query, limit = 8)` | Returns up to `limit` bounded previews with actionable record fields. |

## Configuration and initialization

The built-in configuration is `{"sources":["."]}`.
User settings come from `$XDG_CONFIG_HOME/holz-ui/config.json`, falling back to `~/.config/holz-ui/config.json` when the XDG path is unset or relative.
Project initialization writes only inside the project.
It creates `holz.config.json` with project overrides in `options.config`. An empty object inherits user defaults.
Configuration merges by top-level key, so a project can replace the entire `sources` array.

The CLI and checker resolve defaults directly from the bundled `data/rules.json`.
A project can override a rule by saving a record with the same ID.
Existing copies that exactly match the bundled rule are treated as defaults.
The library still accepts an explicit `options.rulesFile` to seed a custom set of records.
Repeated initialization preserves existing record files and project settings.

`holz inventory` returns current observations from source.
Use `holz put` to retain a named component record when it provides an anchor for guidance or a decision.
Legacy generated observations stay available by ID for projects that linked to them.

## Record schema

The [JSON Schema](../schemas/record.schema.json) defines the persisted format.
Each record lives at `.holz/records/<id>.json`, with the same ID in its filename and contents.

| Field | Requirement |
| --- | --- |
| `id` | 1–128 lowercase ASCII letters, digits, hyphens or underscores, starting with a letter or digit. |
| `type` | One of concept, component, rule, token, theme, pattern, scenario, reference, decision, style or guideline. |
| `title` | A string containing at least one non-whitespace character. |
| `links` | Optional array of unique record IDs. Targets may be added later. |
| Other fields | Optional JSON values preserved by the store. |

## Context lookup

The CLI prioritizes exact project names, aliases, source paths and selectors.
Related rules, patterns, decisions and scenario checks can appear through record links.
It reads a full record when the cached preview is marked truncated.

### Low-level store lookup

For example, `context(root, 'button spacing', 4)` searches for either word.
Lookup treats punctuation as separators and searches IDs, titles, types and nested field values.
Direct matches come first in SQLite BM25 relevance order.
With a limit of two or more, lookup reserves the last slot for a one-hop neighbor of the retained hits when available.
Additional open slots can include more neighbors in either link direction, ordered by the best matching neighbor's score.
Ties use ascending ID order.
A blank query, punctuation-only query or zero limit returns an empty array.
Limits must be nonnegative safe integers.

A preview retains field names and JSON structure.
For example, a rule can supply its method, do/dont examples, applicability limits and source URL.
A decision can supply its action, scope, exceptions, reasons and styles, and a linked component can supply its file path.
Each preview fits within 4,096 UTF-8 bytes of compact JSON.
Large or deeply nested fields can be shortened or omitted, indicated by `truncated: true`.
Link IDs are always complete.
Use the returned ID with `get(root, id)` to expand the full record, including all scope entries and exceptions.

Lookup refreshes `.holz/index.sqlite` inside a transaction.
It checks filenames, device and inode, size, and nanosecond change and modification timestamps before reindexing changed files and pruning deleted records.
Malformed records surface an error and roll back the refresh.
Removing the index while the store is idle causes the next lookup to rebuild it from JSON.
