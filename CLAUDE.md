# CLAUDE.md — working rules for sheetscript

A standalone OSS library: the Excel formula language as data, growing into a
compiled language for spreadsheet models. TypeScript, pnpm, Node ≥24, zero
runtime dependencies in the core. Sibling of openjsxl (same owner, same
approach); sheetscript emits `.xlsx` *through* openjsxl and never duplicates
`openjsxl/formula`.

## The prime rule

The epic docs in `docs/epics/` are the plan of record: nothing gets
implemented before it is defined, scoped, and broken into tasks in its
epic doc. IMPLEMENTATION.md holds the project-wide decisions and the epic
register; ROADMAP.md the what/why; ARCHITECTURE.md the shape. Epic/feature
IDs (`E02`, `F2.1`) are stable — reference them in commits and tests. Tick
task checkboxes as work lands, with as-built notes.

## Working agreements

- **Commit only when the owner says "commit"** — never auto-commit, no
  branches unless asked, the owner pushes/publishes/tags.
- **No Co-Authored-By / AI attribution in commits. Ever.**
- Message style: `area: what — detail`, matching `git log --oneline`.
- Build feature-by-feature: finish a coherent feature, report it, stop for
  review before the next.
- Tests live in `src/__tests__/` (later `packages/*/src/__tests__/`), one
  file per module, same basename.
- Version bumps only on request, README + examples updated first.

## Quality gates (judge by exit code)

`pnpm check` · `pnpm typecheck` · `pnpm test` · `pnpm build` — all green
before reporting a feature done. Grammar changes additionally need corpus
entries: new syntax is not done until it appears in the round-trip corpus
and (once F2.4 lands) survives property fuzzing.

## Core invariants (violating any of these is a bug)

- **Zero runtime dependencies in the core package, permanently**
  (`"dependencies": {}`); the xlsx backend depends on exactly `openjsxl`;
  no GPL/LGPL anywhere in a published package's graph.
- **Failures are positioned values, never throws to callers** —
  `SheetScriptIssue { message, position, length }` into the ORIGINAL source;
  first issue wins; `tryRun` is the one sanctioned catch.
- **The round-trip law**: `parse(serialize(ast))` is structurally identical;
  the serializer is the formatter.
- **Excel compatibility over correctness aesthetics**: `-2^2 = 4`,
  left-associative `^`, binary64 arithmetic. Divergence from Excel is drift
  even when it is "more correct".
- **Numbers stay raw lexeme strings in the AST** — no JS float touches a
  literal.
- **Readonly AST fields**; trees are values, rewrites build new nodes.
- **Deterministic by default**: no volatile functions or dynamic references
  in the language; same source, same bytes.
- **No lint suppressions where a restructure can avoid them**; no `any`.
- **AST export names must not collide with openjsxl's formula exports**
  (both get imported together).

## Licensing fence

Never read or borrow from GPL engines (HyperFormula, Gnumeric, pycel).
Safe references: IronCalc (MIT/Apache-2.0), fast-formula-parser (MIT), the
XLParser *paper* as a spec, Power Fx docs, openjsxl itself.

## Open gates

G1 npm naming (bare name squatted — owner decides scope/dispute/rename
before ANY publish) · G2 surface-syntax sign-off before F2.1 · G3 first
publish timing. Listed in ROADMAP.md §6.
