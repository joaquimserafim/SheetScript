# sheetscript — architecture

## The shape

```
source text (.ss)
  └─ statement lexer/parser  — tiny closed structural grammar (blocks, names, '=')
       └─ expression lexer/parser — the real Excel formula grammar (src/lex.ts, src/parse.ts)
            └─ model IR — declarations + typed Expr ASTs + name table + derived DAG
                 ├─ canonical serializer — formatter and round-trip guarantee (src/serialize.ts)
                 └─ backends — xlsx via openjsxl (first); JS evaluator, SQL (later)
```

One parse produces both name-level and cell-level lineage — the statement AST's
`= expr` children are the expression module's typed `Expr` nodes, never opaque
text (the anti-pattern is dbt hosting SQL as strings).

## Principles

- **Two grammars, one handoff.** The statement lexer owns the file (keywords,
  blocks, comments, newlines); at `=` it hands text + absolute offset to the
  expression lexer, which finds its own end — it already tracks
  string/bracket/quote state, and only it is allowed to decide what a string
  is (the Power Fx-in-YAML wart is the cautionary tale). The two grammars are
  versioned separately: the expression grammar tracks Excel; the statement
  grammar is ours and stays tiny.
- **The DAG is derived, never declared.** Every `NameRef`/`StructuredRef` in
  an expression is a dependency edge. Cycles refuse at compile time with the
  full named path plus the source span of the closing reference.
- **Order never matters.** A file is a set of simultaneous equations;
  reordering declarations is always a no-op.
- **Failures are positioned values.** `SheetScriptIssue { message, position,
  length }` at every layer; first issue wins; callers never see a throw.
- **The serializer is the formatter.** Canonical text with minimal parens,
  `parse(serialize(ast)) ≡ ast` pinned by tests and property fuzzing.
- **Numbers are raw lexemes in the AST.** No JS float touches a literal;
  each backend picks its numeric representation (Excel emission needs none).
- **The authoring/reading boundary is explicit.** sheetscript compiles TO
  stored-form formula text; openjsxl owns reading and evaluating stored
  workbooks. openjsxl's `evaluateWorkbook` doubles as our compiler-test
  oracle.

## Semantics locked early (hard to retrofit)

IEEE 754 binary64 arithmetic (Excel *is* binary64 — exact decimals would be
drift in the flattering direction; an explicit exact mode may come later).
Typed dates in the language, bug-compatible 1900-system serials only at the
Excel boundary. `blank` is first-class and never silently 0 at declaration
level. Errors are values with provenance. No volatile functions
(`NOW`/`RAND*` — inputs, not formulas) and no `INDIRECT`-style dynamic
references: static analyzability is the product.

## Repo layout

```
src/            the expression core (0.1) — a1, tokens, lex, precedence,
                ast, structured, parse, serialize, issue, index
src/__tests__/  one test file per module + the quirks/round-trip corpus
docs/epics/     the plan of record — one doc per epic (E01…), features
                with tasks; indexed from IMPLEMENTATION.md
dist/           tsup output (esm + d.ts)
```

Growth path (0.3, mirroring openjsxl): `packages/core` (language),
`packages/sheetscript` (facade), `packages/xlsx` (the one package that
depends on openjsxl), `packages/fixtures` (.ss programs + expected .xlsx),
later `packages/{lsp,cli,bench,fuzz}` + `examples/` as numbered runnable
scripts. The public API grows only through the core's `index.ts`; the facade
re-exports it.
