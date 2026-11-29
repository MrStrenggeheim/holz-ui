# Import design tokens

`importTokens(root, file, themeId)` synchronously imports one local UTF-8 JSON document into the project registry for `holz tokens FILE THEME_ID`.
Relative input paths resolve from `root`.
The return object contains `themeId`, path-sorted `tokenIds`, and token counts for `created`, `updated` and `unchanged`.

## Source format

The importer walks nested DTCG groups and keeps the explicit `$root` segment in token paths.
An alias such as `{spacing.$root}` addresses the root token of the spacing group.
A declared token type takes precedence, followed by a whole-value alias target's type and then the nearest group type. [DTCG Format Module 2025.10](https://www.designtokens.org/tr/2025.10/format/)

Each token carries both representations of its value.

| Registry field | Contents |
| --- | --- |
| `path`, `file`, `sourceFormat` | Case-sensitive token path, project-relative source filename and format version |
| `dtcg` | Original parsed token object, including its own description, extensions and deprecation metadata |
| `value` | Authored JSON value, including alias strings or a token-level `{"$ref":"…"}` |
| `resolvedValue`, `tokenType` | Concrete JSON value after following references, and effective DTCG type |
| `themeId`, `links` | Owning theme and registry edges to that theme and each directly referenced token |

For example, a spacing alias can retain `"{space.base}"` alongside `{"value":12,"unit":"px"}`.
Searching with `context(root, query)` returns bounded previews and follows registry links in either direction.
Use `get(root, id)` to expand a preview.

## Import scope

Curly-brace references can point forward or chain across groups in the same file.
Local JSON Pointer references can select a whole token value or descend through its object properties and array indices.
Both forms work inside composite values.
Property references use the declared or inherited type of the importing token.

The importer rejects missing targets, token-level dependency cycles, external references, group extension with `$extends`, and pointers outside token values.
It accepts JSON token values without validating each DTCG type's color, dimension or composite constraints.
Group metadata contributes inherited type only.
The original source file retains its formatting and all document metadata.

## Re-import behavior

IDs derive from the theme ID and exact token path, so changing a value or reordering groups preserves registry links.
The importer creates a missing theme and preserves an existing theme record.
A second file can contribute distinct paths to the same theme.
A second file claiming an existing imported path raises an ownership conflict.

Re-import updates changed tokens and dependent aliases and skips writes for identical records.
Import uses upserts, so removing or renaming a source token retains its previous registry record.
Source and ownership validation finish before writes begin.
Each record write is atomic, and rerunning the import completes an interrupted batch.
