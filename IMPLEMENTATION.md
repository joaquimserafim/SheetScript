# sheetscript — implementation index

The prime rule: nothing gets implemented before it is defined, scoped, and
broken into tasks in its epic doc under [docs/epics/](docs/epics/). This
file holds what crosses epics: the project-wide decisions, the epic
register, and the design-gated backlog. Epic/feature IDs (`E02`, `F2.1`)
are stable — commits and tests reference them. Status glyphs: ☐ not
started · ◐ in progress · ☑ done.

See [ROADMAP.md](ROADMAP.md) for the what/why and
[ARCHITECTURE.md](ARCHITECTURE.md) for the shape.

## Epic register

| Epic | Theme | Version | Status | Doc |
| --- | --- | --- | --- | --- |
| **E01** | Expression core | 0.1 | ☑ built 2026-08-15 | [docs/epics/E01-expression-core.md](docs/epics/E01-expression-core.md) |
| **E02** | The language exists | 0.2 | ☐ | [docs/epics/E02-the-language-exists.md](docs/epics/E02-the-language-exists.md) |
| **E03** | Compile to .xlsx | 0.3 | ☐ | [docs/epics/E03-compile-to-xlsx.md](docs/epics/E03-compile-to-xlsx.md) |
| **E04** | Editor DX | 0.4 | ☐ | [docs/epics/E04-editor-dx.md](docs/epics/E04-editor-dx.md) |
| **E05** | Modules & scenarios | 0.5 | ☐ | [docs/epics/E05-modules-scenarios.md](docs/epics/E05-modules-scenarios.md) |

E02 and E03 are scoped feature-by-feature with tasks; E04 and E05 are
scoped at outline depth and get full feature records when they are next
up. Open founder gates (G1 naming · G2 syntax · G3 publish timing · G4
time-series axis) live in [ROADMAP.md §6](ROADMAP.md).

---

## Project-wide decisions (set here so epics don't re-litigate)

1. **Program shape: declarative file DSL** *(founder, 2026-08-15).* A `.ss`
   file declares a model — named values, functions, tables, sheets — with
   Excel-formula expressions inside.
2. **First backend: `.xlsx` via openjsxl** *(founder, 2026-08-15).* Compiled
   formulas travel as stored-form text (no leading `=`) in openjsxl's
   `StyledCell.formula` and `DefinedName.refersTo`; workbook assembly is
   `writeXlsx(WorkbookInput)`. sheetscript never duplicates
   `openjsxl/formula` (reading/evaluating stored workbooks); it *uses*
   `evaluateWorkbook` as a test oracle.
3. **References: names first, A1 for interop** *(founder, 2026-08-15).*
   Models reference named declarations and table columns; raw A1/sheet-
   qualified refs stay legal in expressions for import/export fidelity.
4. **One binding syntax everywhere:** `Name = <excel-expr>` — Malloy's
   uniformity plus AFE compatibility (Microsoft's `name = expression;`
   module form).
5. **Statement grammar is closed and structural** (HCL's lesson):
   `keyword Name { … }` blocks and bindings only; it never grows expression
   features. New block kinds are schema, not grammar. The six statement
   keywords (`value`, `function`, `table`, `column`, `rows`, `sheet`) are
   reserved at statement level only; expressions are unaffected.
6. **Order-independence + derived DAG** (Power Fx + dbt): a file is
   simultaneous equations; every `NameRef`/`StructuredRef` is a dependency
   edge; cycles refuse with the named path AND the span of the reference
   that closes the cycle.
7. **Semantics locked now** (hard to retrofit): IEEE binary64 arithmetic
   (Excel-compat; raw-lexeme literals keep an explicit exact mode possible
   later) · typed dates with the bug-compatible 1900-serial bridge only at
   the Excel boundary · first-class `blank`, Excel's coercion table
   implemented once in the compat layer · errors as values with provenance.
8. **Deterministic by default:** volatile functions (`NOW`, `TODAY`,
   `RAND`, `RANDBETWEEN`) and dynamic references (`INDIRECT`, ranged
   `OFFSET`) are typed-rejected in declarations. Time and randomness enter
   as *inputs*, never as formulas.
9. **Dependency policy:** the core package keeps `"dependencies": {}`
   permanently, asserted in CI. The xlsx backend package depends on exactly
   `openjsxl`. The LSP package takes the `vscode-languageserver` family.
   The CLI targets Node ≥24 built-ins. No GPL/LGPL anywhere in any
   published package's graph. Every runtime dep needs a README entry: why
   it exists, what removing it would take.
10. **AST export names must not collide with openjsxl's formula exports**
    (`CellRef` vs openjsxl's `CellRefNode` precedent) — both get imported
    together; check at every export addition.
11. **npm naming is gated (G1):** bare `sheetscript` is squatted. No
    publish under any name until the founder closes G1. The language's
    *name* is independent of the npm coordinates.
12. **Program-level diagnostics are per-declaration:** each declaration
    parses in isolation; an issue inside one declaration is recorded and
    parsing resyncs at the next declaration boundary. First-issue-wins
    still holds *within* a declaration/expression. One broken binding must
    not hide the other forty-nine — this is what makes the LSP (E04)
    honest.
13. **Comments are part of the program.** `//` comments attach as leading
    trivia to the following declaration (file-trailing comments attach to
    a program-level slot) and the formatter re-emits them. A formatter
    that eats comments is a bug; the program round-trip property includes
    them.
14. **Diagnostics carry an optional `severity`** (`"error"` default,
    `"warning"`): unresolved names and interop A1 nudges are warnings;
    everything that prevents compilation is an error. Additive field on
    `SheetScriptIssue`.

---

## Design-gated backlog (not epics yet)

- **G4 · Time-series axis** — the biggest open language-design question:
  FP&A models are lines *over periods* (months/quarters), not scalars. A
  `series` declaration over a declared axis, relative references
  (`Revenue[m-1]`), and grid emission per-period would make sheetscript a
  real modeling language rather than a workbook DSL. Deliberately not
  sketched further — it deserves its own research + design epic, and
  nothing in E02/E03 blocks on it (scalars and tables stay valid).
- **Evaluator package** — headless compute: binary64 + Excel's 15-digit
  display semantics + near-zero snap; function library validated against a
  golden corpus recalculated by actual Excel (formulajs as scaffold, never
  oracle); errors with provenance; zero-dep default, decimal.js only
  behind an explicit exact-mode entry.
- **Playground** — CodeMirror 6 + Lezer statement grammar
  (highlight-grade), the same LSP in a Web Worker via
  `@codemirror/lsp-client`.
- **SQL backend** — models as views/CTEs; the reason the IR keeps clean
  name-level lineage.
- **Packages/registry** (AFE's gist imports prove demand) · **tree-sitter**
  (permanent second grammar — last) · **grid↔text bidirectionality**
  (Mesh's unsolved UX; research) · **bench/fuzz packages** (tinybench via
  `vitest bench`; deep-fuzz CI job) · **Google Sheets dialect + locale
  packs** (the expression core's `Separators` seam and the documented
  Sheets delta already reserve the space).
