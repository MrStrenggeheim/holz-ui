# The Holz record model

The [sample registry](../examples/registry/) describes one task across three editors: find the right Save action.
Each JSON file holds one record with a stable `id`, a `type` and a human-readable `title`.
Optional `links` point to related IDs and let a task search reach neighboring records in either direction.

| Record type | What to record | Workbench example |
| --- | --- | --- |
| Concept | The outcome the design should support | Recognize Save when switching editors |
| Pattern | Where and when to compose controls | Put the named Save action in its editor section |
| Component | Implementation `file`, `selector`, task `role`, native role and `states` | All three buttons share the save role and native keyboard focus |
| Style | Appearance and the scope in which it applies | Only Notebook uses the clay treatment |
| Token | A named design value and its purpose | `save-surface` describes the clay fill |
| Theme | Values chosen for a particular appearance | The light palette assigns `save-surface` its color |
| Guideline | Advice, scope and examples | Include the document name in a shared view |
| Scenario | Starting steps, actions and an observable result | Tab to Diagram and return to Notebook |
| Reference | A reproducible `fixture` and the state it represents | All three button treatments at rest |

The [schema](../schemas/record.schema.json) allows descriptive fields such as `states` and `values`.
Here the token and theme describe literals in the [HTML fixture](../examples/workbench/index.html).
The scenario is a manual keyboard walkthrough. A scenario with a `command` array can also run through `holz check --run`.
The reference identifies a starting view; approval adds a baseline hash through the [snapshot workflow](check.md).

## Import and retrieve by task

Run from the repository root with Node 24 or later.
The fixture paths resolve from the sample project root, so copy the HTML into the same relative location before importing.

```sh
sample=$(mktemp -d)
mkdir -p "$sample/examples/workbench"
cp examples/workbench/index.html "$sample/examples/workbench/"
holz() { node bin/holz.mjs "$@" --root "$sample"; }
holz init
for record in examples/registry/*.json; do holz put "$record"; done
holz list component
holz context "keyboard diagram" --limit 6
holz get keyboard-editor-scenario
holz get editor-save-pattern
holz check
```

Use `list` to browse by type and `context` to search by task language.
For the keyboard task, open the scenario by ID and follow its `links` to the pattern and reference.
From the pattern, `holz get editor-save-control` supplies the selector and focus behavior.
Run `check` after the complete import to catch dangling links or a missing component file.
