# Sources and reuse

The [rulebook](../data/rules.json) contains original Holz review instructions, examples and counterexamples.
Each record names its primary source, the surface it applies to, a way to inspect it and a limit on the conclusion.
Use the ID to find the record after project initialization.

## Reading a rule

`scope` selects the relevant situation and `limit` records exceptions or assumptions.
`method` describes the evidence to collect.
`error` marks a potential accessibility defect once applicability is established, and `warning` asks for design judgment.
These records seed the [record store](../lib/store.mjs) for retrieval and review.
The [checker](../lib/check.mjs) executes separately configured checks. The severity field alone does not execute a test.
The optional `holz check --a11y` integration also runs [axe-core](https://github.com/dequelabs/axe-core) against the specified fixtures and reports the matching selectors and rule documentation.

## Sources integrated into the rulebook

The links identify the authority for each principle.
The review methods, examples and severity assignments are Holz editorial choices.

| Evidence and primary source | Rule ID | Capability and boundary |
| --- | --- | --- |
| [W3C, WCAG 2.2, SC 1.4.3 (AA)](https://www.w3.org/TR/2024/REC-WCAG22-20241212/#contrast-minimum) | `text-contrast` | Assess text legibility using the applicable size threshold. |
| [W3C, WCAG 2.2, SC 1.4.1 (A)](https://www.w3.org/TR/2024/REC-WCAG22-20241212/#use-of-color) | `state-color` | Distinguish meaning where hue is unavailable. |
| [W3C, WCAG 2.2, SC 2.4.7 (AA)](https://www.w3.org/TR/2024/REC-WCAG22-20241212/#focus-visible) | `focus-visible` | Locate keyboard focus in a keyboard-operable interface. |
| [W3C, WCAG 2.2, SC 2.5.8 (AA)](https://www.w3.org/TR/2024/REC-WCAG22-20241212/#target-size-minimum) | `pointer-target` | Evaluate hit areas and permitted exceptions in CSS pixels. |
| [W3C, WCAG 2.2, SC 2.1.1 (A)](https://www.w3.org/TR/2024/REC-WCAG22-20241212/#keyboard) | `keyboard-task` | Complete endpoint-based tasks from the keyboard. |
| [W3C, WCAG 2.2, SC 1.4.10 (AA)](https://www.w3.org/TR/2024/REC-WCAG22-20241212/#reflow) | `reflow-content` | Read and act at narrow dimensions, preserving essential two-dimensional content. |
| [Deque University, axe-core 4.10, button-name](https://dequeuniversity.com/rules/axe/4.10/button-name) | `button-name` | Detect a missing button name, then review its meaning in context. |
| [Apple, Human Interface Guidelines, Typography](https://developer.apple.com/design/human-interface-guidelines/typography) | `scale-type` | Inspect Apple layouts at accessibility text sizes. |
| [Apple, Human Interface Guidelines, Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility) | `ios-hit-area` | Size the native hit region in platform points. |
| [Paul M. Fitts, Journal of Experimental Psychology 47 (1954), pp. 381–391](https://doi.org/10.1037/h0055392) | `aimed-movement` | Compare pointing distance and target width for practiced movements. |
| [Eric J. Johnson and Daniel Goldstein, Do Defaults Save Lives? (2003)](https://doi.org/10.1126/science.1091721) | `initial-choice` | Inspect the consequence of leaving a choice untouched. |
| [Don Norman, The Design of Everyday Things, revised edition, ch. 4](https://jnd.org/books/the-design-of-everyday-things-revised-and-expanded-edition/) | `operation-feedback` | Connect a system response to the action that caused it. |
| [Ben Shneiderman et al., Designing the User Interface, 6th ed., §3.3.4](https://www.cs.umd.edu/users/ben/goldenrules.html) | `undo-change` | Check whether an edit can be reversed at a meaningful boundary. |
| [Jakob Nielsen, 10 Usability Heuristics for User Interface Design](https://www.nngroup.com/articles/ten-usability-heuristics/) | `empty-results` | Apply recovery and user-control heuristics to filtered results. |
| [Kelley Gordon, 5 Principles of Visual Design in UX](https://www.nngroup.com/articles/principles-visual-design/) | `group-labels` | Use proximity to communicate group membership. |
| [Adam Wathan and Steve Schoger, Refactoring UI, public border example](https://refactoringui.com/) | `quiet-dividers` | Compare visual separators using the authors’ publicly illustrated technique. |
| [Luke Wroblewski, Inline Validation in Web Forms (2009)](https://alistapart.com/article/inline-validation-in-web-forms/) | `validation-timing` | Evaluate feedback timing for partially entered answers. |
| [GOV.UK Design System, Error message](https://design-system.service.gov.uk/components/error-message/) | `recover-input` | Keep editable answers available after a validation error. |

Fitts’s original 1954 experiments varied movement amplitude and target tolerance in physical tasks.
Holz uses that relationship to motivate a comparison on the intended device. [Original paper](https://www2.psychology.uiowa.edu/faculty/mordkoff/infoproc/pdfs/Fitts%201954.pdf)

Johnson and Goldstein examined donor choices under different defaults, including a controlled choice experiment and comparisons between countries.
The recommendation to review a sharing preset is a Holz application of that finding. [Authors’ paper](https://business.columbia.edu/sites/default/files-efs/imce-uploads/CDS/Johnson_Defaults.pdf)

Validation timing illustrates why product context matters.
A registration form can benefit from timely feedback on a finished answer, while GOV.UK advises waiting until a user tries to continue in its service flows. [Wroblewski’s study](https://alistapart.com/article/inline-validation-in-web-forms/) · [GOV.UK validation pattern](https://design-system.service.gov.uk/patterns/validation/)

## Frameworks and tools

These upstream sources informed component discovery, design review, interaction testing, and token import.
Links identify the source revision and its license.

| Source | Technique | Use in Holz | License at revision |
| --- | --- | --- | --- |
| [mblode/agent-skills · skills/ui-design/references/design-system-extract.md](https://github.com/mblode/agent-skills/blob/f0b5cd4fc28a3598ecc01a8e480ea64c8a92d0c3/skills/ui-design/references/design-system-extract.md) | Trace a component back to a production caller | Original guidance in `trace-component` | [MIT](https://github.com/mblode/agent-skills/blob/f0b5cd4fc28a3598ecc01a8e480ea64c8a92d0c3/LICENSE.md) |
| [pbakaus/impeccable · .agents/skills/impeccable/reference/critique.md](https://github.com/pbakaus/impeccable/blob/2fc5e1459efbbf06d92c7306517c286bf12490cf/.agents/skills/impeccable/reference/critique.md) | Critique the hierarchy of a rendered screen | Inspiration for visual review | [Apache-2.0](https://github.com/pbakaus/impeccable/blob/2fc5e1459efbbf06d92c7306517c286bf12490cf/LICENSE) |
| [murphytrueman/design-system-ops · skills/governance-encoder/SKILL.md](https://github.com/murphytrueman/design-system-ops/blob/f1678981b69bb0a55d1003f494fff37e95ff6e74/skills/governance-encoder/SKILL.md) | Translate a local design policy into a source check | Inspiration for project-defined checks | [MIT](https://github.com/murphytrueman/design-system-ops/blob/f1678981b69bb0a55d1003f494fff37e95ff6e74/LICENSE) |
| [stevensmith-design/agentic-design-kit · skills/ui-design-review/SKILL.md](https://github.com/stevensmith-design/agentic-design-kit/blob/8c98ee9a8ef0b7714bc386eca570c9efaf67ea43/skills/ui-design-review/SKILL.md) | Review a screen against its design intent | Inspiration for reference review | [MIT](https://github.com/stevensmith-design/agentic-design-kit/blob/8c98ee9a8ef0b7714bc386eca570c9efaf67ea43/LICENSE) |
| [vdigitaldesign/design-agent-skills · packages/codex/skills/frame-design-task/SKILL.md](https://github.com/vdigitaldesign/design-agent-skills/blob/3c712c8ad82167584f2ea3141b15f00f1b7842e1/packages/codex/skills/frame-design-task/SKILL.md) | Frame the task and its success condition | Original guidance in `frame-scenario` | [MIT](https://github.com/vdigitaldesign/design-agent-skills/blob/3c712c8ad82167584f2ea3141b15f00f1b7842e1/packages/codex/skills/frame-design-task/LICENSE) |
| [prangishviliAbe/agent-skills · ui-ux/SKILL.md](https://github.com/prangishviliAbe/agent-skills/blob/72580c2903bd8e9c769a398cb3c12c00353cc91d/ui-ux/SKILL.md) | Operate a task through success and recovery | Inspiration only | [No license file found](https://github.com/prangishviliAbe/agent-skills/tree/72580c2903bd8e9c769a398cb3c12c00353cc91d) |
| [microsoft/playwright · docs/src/test-snapshots-js.md](https://github.com/microsoft/playwright/blob/a804c193562095b0da20e5d4679fa87e4c8e5563/docs/src/test-snapshots-js.md) | Compare rendered states under repeatable conditions | Optional runtime integration and `compare-reference` | [Apache-2.0](https://github.com/microsoft/playwright/blob/a804c193562095b0da20e5d4679fa87e4c8e5563/LICENSE) |
| [mobile-dev-inc/Maestro · README.md](https://github.com/mobile-dev-inc/Maestro/blob/81492bbb1f57d4aa4745d4b985a422f2c738e211/README.md) | Exercise a mobile journey on a device | Inspiration only | [Apache-2.0](https://github.com/mobile-dev-inc/Maestro/blob/81492bbb1f57d4aa4745d4b985a422f2c738e211/LICENSE) |
| [design-tokens/community-group · www/src/pages/TR/2025.10/format/index.html](https://github.com/design-tokens/community-group/blob/882ebd6716abef9a46d8ef5fb12e82009d6cee2e/www/src/pages/TR/2025.10/format/index.html) | Describe token values and aliases across tools | Design-token import format | [W3C Software and Document License (reports)](https://github.com/design-tokens/community-group/blob/882ebd6716abef9a46d8ef5fb12e82009d6cee2e/LICENSE.md) |

Playwright is an optional package dependency used for browser rendering and capture.
The pin above documents the upstream comparison method, while the package manifest controls the installed version.
Holz implements its own reference approval and comparison. [Package manifest](../package.json) · [Snapshot implementation](../lib/snapshot.mjs)

## Reuse decisions

- Books, papers, Apple guidance, practitioner articles and Deque documentation supply attributed ideas or facts. Holz distributes its own examples and links to the originals.
- WCAG criterion identifiers, levels and thresholds retain their defined scope. Consult the normative text for a conformance decision. [WCAG 2.2](https://www.w3.org/TR/2024/REC-WCAG22-20241212/)
- For future redistribution of MIT or Apache material, retain the applicable license and copyright notices, check path-specific notices and identify changes as required. [Impeccable third-party notices](https://github.com/pbakaus/impeccable/blob/2fc5e1459efbbf06d92c7306517c286bf12490cf/NOTICE.md)
- The linked ui-ux skill has no identifiable license file at the cited revision. Use its ideas by reference and obtain permission before redistributing its material.
- DTCG assigns different terms to reports and software. The linked format is a report. [Repository licensing](https://github.com/design-tokens/community-group/blob/882ebd6716abef9a46d8ef5fb12e82009d6cee2e/LICENSE.md)
