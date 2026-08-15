# sheetscript — roadmap

This document is the *what* and *why*; the project-wide decisions and epic
register live in [IMPLEMENTATION.md](IMPLEMENTATION.md), and each epic's
feature-by-feature breakdown with scoped, trackable tasks lives in
[docs/epics/](docs/epics/).

## 1. Vision

**A high-level language for spreadsheets** ("a 4GL whose domain is the
spreadsheet model"): you write a model as a small, git-diffable source file —
named values, functions, tables, sheets, with real Excel-formula expressions
inside — and compile it into a working `.xlsx` with live formulas. Models get
what code has always had and spreadsheets never did: diffs, code review,
tests, CI, refactoring. The grid stays the *output*, fully usable in Excel;
the source of truth becomes text.

## 2. Why now — the gap

Verified 2026-08-15 (see the scoping research):

| Who | What they built | The gap we exploit |
| --- | --- | --- |
| Microsoft Power Fx | Excel-formula language for apps (MIT, C#) | No workbook target; **no TS engine** — JS port "no ETA" since 2023 |
| Excel Labs AFE | Named-LAMBDA modules as code | Trapped *inside* the workbook; gist-paste imports; no file format, no git story |
| calculang | A language for calculations (AGPL) | Replaced the spreadsheet instead of compiling to it; near-zero adoption |
| Gencel (academic, 2005) | Templates compiled to correct workbooks | Proved the concept, long dead |
| xlsxwriter / builder APIs | Programmatic workbook writing | APIs, not languages — no source format, no formula semantics |
| git-xl / xltrail / sc-im | Spreadsheet version control | Diff VBA or their own format, never Excel-formula source |

**Nobody owns "textual source of Excel-formula semantics → deterministic
.xlsx".** And nobody has an open TypeScript engine for the real Excel formula
grammar — sheetscript's expression core (built) is already that.

## 3. Strategy

**Own the authoring layer; stand on openjsxl for the file layer.** sheetscript
compiles programs to stored-form formula text and hands it to
[openjsxl](https://github.com/joaquimserafim/openjsxl)
(`StyledCell.formula`, `WorkbookInput.definedNames`) for byte-deterministic
`.xlsx` emission. openjsxl's own formula module keeps owning the *reading*
side (parsing + evaluating formulas stored in workbooks); sheetscript never
duplicates it — it even uses `evaluateWorkbook` as a test oracle for its own
output.

## 4. Principles

1. **The expression language is Excel's, exactly** — quirks and all
   (`-2^2 = 4`); compatibility is the product, correctness drift is a bug.
2. **The statement language stays tiny** — a closed structural grammar
   (HCL's lesson); all computational power lives in expressions.
3. **A program is a set of simultaneous equations** — declaration order never
   matters (Power Fx's lesson); the dependency graph *is* the semantics, and
   it is derived from references, never declared (dbt's lesson).
4. **Failures are positioned values, never throws** — teaching messages
   pointing at exact spans, at every layer.
5. **Deterministic by construction** — no volatile functions, no dynamic
   references; same source, same bytes.
6. **Zero runtime dependencies in the core, forever** — backends and tooling
   carry their own honest budgets; no copyleft anywhere in published
   packages.

## 5. Milestones

Legend: ☐ not started · ◐ in progress · ☑ done

Shipped so far: the expression core (0.1) — lexer, Pratt parser, typed AST,
canonical serializer, 151-test corpus with the round-trip property.

| Version | Theme | Outcome | Status |
| --- | --- | --- | --- |
| **0.1** | Expression core | The real Excel formula grammar in TS: lex → parse → typed AST → canonical serialize, round-trip pinned, positioned refusals | ☑ built (unpublished — naming gate G1) |
| **0.2** | The language exists | Statement grammar (`value`, `function`, `table`, `sheet`) hosting the expression grammar; model IR + name table; derived DAG with positioned cycle refusal; order-independence; property fuzzing | ☐ |
| **0.3** | Compile to .xlsx | `sheetscript build model.ss` → deterministic workbook via openjsxl (cells + defined names); monorepo split; examples; oracle loop (openjsxl eval + openpyxl read-back) | ☐ |
| **0.4** | Editor DX | LSP server (diagnostics, formatting-by-serializer, go-to-def, completion) + TextMate highlighting + VS Code extension | ☐ |
| **0.5** | Modules & scenarios | `import "./x.ss" as M`; `extends` refinement (scenario overrides); annotation checking (`percent`, currency, date) | ☐ |
| **later** | Evaluator | Headless compute: doubles + Excel semantics layer, golden corpus recalculated by Excel as the oracle | ☐ |
| **later** | Playground | CodeMirror 6 + Lezer highlighting, the same LSP in a worker | ☐ |
| **later** | SQL backend · packages · tree-sitter · exact-decimal mode · grid↔text | Each behind its own design gate | ☐ |

## 6. Open gates (founder decisions)

- **G1 · npm name.** Bare `sheetscript` is squatted (abandoned 2021 package,
  dead repo link, ISC). Options: publish scoped (`@sheetscript/*` /
  `@joaquimserafim/sheetscript`), file npm's abandoned-package dispute, or
  rename before first publish. Decide before anything ships to npm.
- **G2 · Surface syntax sign-off.** The v0.2 sample in IMPLEMENTATION.md is a
  working sketch; the founder signs the concrete grammar before F2.1 builds.
- **G3 · First publish timing** — after 0.2 (language parses) or after 0.3
  (the xlsx demo exists). The demo is the pitch; recommendation is 0.3.
- **G4 · Time-series axis** — whether/when the language grows period axes
  (`Revenue[m-1]` over months). Its own research + design epic; nothing in
  0.2/0.3 blocks on it.

## 7. How we track

Work is organized as epics (`E02`) holding features (`F2.1`) holding task
checkboxes; IDs are stable and referenced by commits and tests. Each epic
is a doc in [docs/epics/](docs/epics/) — the plan of record: nothing gets
built before it is defined, scoped, and broken into tasks there. Deep
detail near-term (E02/E03), outline depth for later epics until they are
next up.
