# E02 · The language exists (0.2) — ☐

**Epic goal.** A `.ss` file parses to a model IR with a name table and a
derived dependency graph; refusals are positioned and per-declaration; the
formatter round-trips programs including comments. No compilation yet.

**Governing decisions:** [IMPLEMENTATION.md](../../IMPLEMENTATION.md)
project-wide decisions — especially 4 (one binding syntax), 5 (closed
structural grammar), 6 (order-independence + derived DAG), 12
(per-declaration diagnostics), 13 (comments are part of the program), 14
(diagnostic severity).

**Release rule.** All gates green; every new syntax form appears in the
program corpus AND survives property fuzzing before the epic closes; README
documents the language as it actually parses.

**Out of scope (whole epic).** Imports (E05), `extends` (E05), annotation
*checking* (E05), any evaluation or emission (E03+), time-series axes (gate
G4).

## The surface syntax (founder gate G2 — sign before F2.1 merges)

```
// model.ss — a program is a set of simultaneous equations.
value TaxRate = 0.21
value Growth: percent = 0.08          // ': annotation' parsed, unchecked until E05

function Npv(rate, flows) = SUMPRODUCT(flows/(1+rate)^SEQUENCE(ROWS(flows)))

table Costs {
  column Month
  column Base
  column Amount = [@Base]*(1+TaxRate)  // structured refs already parse
  rows = {"Jan",100;"Feb",120}         // an Excel array constant — rows ; columns ,
}

sheet Model {
  Revenue    = 1000*(1+Growth)
  TotalCosts = SUM(Costs[Amount])
  Profit     = Revenue-TotalCosts
}
```

Note `rows = {…}`: table data is an ordinary Excel array-constant
expression — the grammar already parses it; the array's rows must match the
declared non-formula columns (an F2.2 diagnostic, not a grammar rule).
External data (CSV, ranges) is a later epic.

---

## F2.1 — Statement grammar + two-lexer handoff ☐

**Context.** The outer language: blocks, bindings, comments. The expression
lexer must find each formula's own end — the outer scanner never tokenizes
inside formulas (Power Fx's YAML integration had to ban `#` and `:` in
formulas because YAML scanned first; we avoid the entire wart). The
expression lexer already tracks string/quote/bracket state correctly, so it
is the only component allowed to decide where a formula stops.

**Scope (in).** Grammar (EBNF sketch, final form pinned by G2):

```
program      := (declaration | blank)*            -- comments = leading trivia
valueDecl    := "value" Name annotation? "=" expr EOL
functionDecl := "function" Name "(" params? ")" "=" expr EOL
tableDecl    := "table" Name "{" (columnDecl | rowsDecl)* "}"
columnDecl   := "column" Name annotation? ("=" expr)? EOL
rowsDecl     := "rows" "=" expr EOL
sheetDecl    := "sheet" Name "{" binding* "}"
binding      := Name annotation? "=" expr EOL
annotation   := ":" Name
```

- Statement names reuse the expression grammar's identifier rules (so a
  name can never look like a cell reference — the same fence, one
  definition).
- Formula termination: the expression lexer gains an options parameter
  `{ baseOffset?: number; terminator?: "newline" }` — in terminator mode it
  ends the token stream at a newline seen while its own paren/brace/bracket
  depth is 0. Multi-line formulas happen naturally inside open parens (like
  Python); no continuation character. `baseOffset` keeps every
  `SheetScriptIssue.position` absolute into the source file.
- Per-declaration recovery (decision 12): on an issue, record it and resync
  at the next line that starts with a statement keyword at brace-depth 0.
- Comments (decision 13): `//` to end of line, attached as leading trivia.
- `parseProgram(text)` returns `{ program, issues }` — a program AST with
  possibly-broken declarations elided and ALL positioned issues collected.

**Scope (out).** Any semantic checking (F2.2); formatting (F2.3);
annotations beyond carrying the name; string escapes in the statement layer
(there are none — strings only exist inside expressions).

**Design notes.** New modules live under `src/program/` — the expression
core stays where it is (`src/*.ts`), which keeps E01's public API and git
history untouched; the eventual monorepo split (F3.2) moves both wholesale.
The expression-lexer options are additive with defaults preserving current
behavior — the 151 existing tests must not change.

**Tasks.**
- [ ] `src/program/tokens.ts` — statement token model (keyword, name,
      brace, annotation colon, EOL, trivia) with positions
- [ ] `src/lex.ts` — additive `LexOptions { baseOffset?, terminator? }`;
      depth-tracked newline termination; existing call sites unchanged
- [ ] `src/parse.ts` — `parseExpressionAt(text, offset, options)` variant
      returning `{ expr, end }` for the handoff (wraps existing internals)
- [ ] `src/program/ast.ts` — `Program`, `ValueDecl`, `FunctionDecl`,
      `TableDecl`, `ColumnDecl`, `SheetDecl`, `Binding`, spans + trivia,
      readonly throughout
- [ ] `src/program/parse.ts` — declaration parser with per-declaration
      recovery; `parseProgram` collecting all issues
- [ ] `SheetScriptIssue.severity?` added (decision 14)
- [ ] Tests: one file per new module; a refusal-recovery suite proving two
      broken declarations yield two issues and the third still parses
- [ ] **Founder gate G2:** sample syntax signed before merge

**Acceptance.** The G2 sample parses to the expected declaration AST with
exact spans; a file with two broken and three good declarations reports two
positioned issues and three parsed declarations; expression-core tests
untouched and green.

---

## F2.2 — Model IR, name table, derived DAG ☐

**Context.** The semantics layer: which names exist, what references what,
in what order the model computes. The DAG is derived from references —
dbt's structural idea — and cycle errors print the full named path plus the
source span of the closing reference (dbt cannot do positions; we can).

**Scope (in).**
- `src/program/ir.ts` — resolved model: declarations indexed by canonical
  name; each binding holds its `Expr` plus extracted references.
- Namespace: one flat scope holding value/function/table/sheet names AND
  sheet-line names (dotted `Model.Profit` access is reserved for E05; in
  E02 a sheet line's bare name must be unique file-wide). Case-insensitive
  compare, case-preserving store (Excel's rule). Duplicates: positioned
  error on the *second* definition naming the first's location.
- Reference extraction: walk every `Expr` — `NameRef` → declaration edge;
  `StructuredRef` → table + column edge; `SheetPrefix` names resolve only
  toward E03 layout (warning if unknown); raw `CellRef`/spans produce an
  interop *warning* (decisions 3 + 14), never an error.
- Table checks: `rows` array width vs non-formula column count; formula
  columns may not also receive data; `rows` elements are constants by
  grammar (array literals already enforce it).
- Toposort (deterministic order: declaration order among independents);
  cycle refusal message: `Found a cycle: Profit → TotalCosts → Profit` +
  span of the reference closing the cycle.
- Unresolved names: warnings carrying the name and span (Excel tolerates
  until evaluation; the xlsx backend still emits — Excel shows #NAME?).

**Scope (out).** Cross-file anything (E05); evaluation; layout.

**Tasks.**
- [ ] `src/program/ir.ts` — IR types (readonly, spans kept)
- [ ] `src/program/resolve.ts` — name table, duplicate/unresolved
      diagnostics, table-shape checks
- [ ] `src/program/graph.ts` — edge extraction walker over `Expr`
      (structured + name refs), toposort, cycle path with closing span
- [ ] Tests: the G2 sample's exact DAG
      (`TaxRate → Costs[Amount] → TotalCosts → Profit`,
      `Growth → Revenue → Profit`); a deliberate cycle's exact message and
      span; duplicate-name and width-mismatch refusals

**Acceptance.** `resolveProgram(parseProgram(sample))` returns an IR whose
topological order is stable and correct; every diagnostic carries a
position and the right severity.

---

## F2.3 — Program formatter ☐

**Context.** The serializer is the formatter (E01's law, lifted a level).
Canonical layout makes diffs meaningful — the whole git-friendly pitch.

**Scope (in).** `src/program/serialize.ts`: canonical program text —
declarations in *source order* (order is semantically meaningless but the
formatter must not reorder: diffs stay minimal), one blank line between
top-level declarations, block braces on the declaration line, tab
indentation inside blocks, expressions via the existing canonical
expression serializer, comments re-emitted verbatim above their
declaration. Property: `parseProgram(serializeProgram(ir)) ≡ ir` including
trivia; serialization is a fixed point.

**Tasks.**
- [ ] `src/program/serialize.ts` + tests (layout pins + the lifted
      round-trip property + fixed-point over the program corpus)
- [ ] `src/program/__tests__` corpus: `.ss` fixture files covering every
      declaration form (also consumed by F2.4 and later by E03 fixtures)

---

## F2.4 — Property fuzzing ☐

**Context.** The corpus pins known shapes; properties find the unknown
ones. fast-check is the unrivalled TS property-testing library and
integrates first-party with vitest.

**Scope (in).** devDeps: `fast-check` + `@fast-check/vitest`. Arbitraries
in `src/__tests__/arbitraries.ts` (test helper, not a module): recursive
`Expr` generation mirroring the grammar (`fc.letrec`, weighted `fc.oneof`
per node kind, depth caps), plus a statement-level program generator
composing them. Three laws, each its own labelled property: (1) round-trip
identity, expression- and program-level; (2) serialize idempotence; (3) the
parser never throws — only returns issues — over `fc.string()`, mutated
corpus entries, and near-grammar strings.

**Tasks.**
- [ ] Arbitraries (expression + program) with shrinking-friendly structure
- [ ] `src/__tests__/property.test.ts` — the three laws via `test.prop`
- [ ] CI keeps default run counts; `FUZZ_LONG=1` raises them (openjsxl's
      smoke-vs-deep split)

---

## Epic acceptance & execution order

The G2 sample parses, resolves, formats, and round-trips; property suites
run in `pnpm test`; all quality gates green; README's language section
rewritten to match what actually parses.

F2.1 → F2.2 → F2.3 → F2.4 (2.3 and 2.4 can overlap).
