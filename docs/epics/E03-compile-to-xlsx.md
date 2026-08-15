# E03 · Compile to .xlsx (0.3) — ☐

**Epic goal.** `sheetscript build model.ss` emits a deterministic workbook
that opens clean in Excel with live formulas. The demo IS the pitch: "write
code, get a spreadsheet."

**Governing decisions:** [IMPLEMENTATION.md](../../IMPLEMENTATION.md)
project-wide decisions — especially 2 (openjsxl is the file layer;
sheetscript never duplicates `openjsxl/formula`), 8 (deterministic by
default), 9 (dependency policy), 11 (naming gate G1 before any publish).

**Release rule.** G1 (naming) must be closed before this epic's publish
step; the oracle loop (F3.4) gates the epic — no release without recorded
evidence that a real Excel opens the flagship example without repair
prompts and computes the expected values.

**Out of scope (whole epic).** Reading .xlsx (openjsxl's job, and an
anti-goal here); evaluation inside sheetscript; styles beyond the
annotation number-format touch in F3.3; charts/pivots; time-series axes
(gate G4).

**The openjsxl seam (from the 2026-08-15 analysis).** Formulas travel as
stored-form text (no leading `=`) in `StyledCell { value?, style?,
formula? }`; workbook assembly is `await writeXlsx(WorkbookInput)`
(deterministic bytes, typed `invalid-input` rejection); named formulas go
through `WorkbookInput.definedNames: DefinedName[]` (`refersTo` carried
verbatim, `_xlnm.` reserved prefixes rejected, sheet scope via 0-based
`localSheetId`); `openjsxl/formula`'s `evaluateWorkbook` reads our emitted
files back — the built-in oracle.

---

## F3.1 — Layout & compilation mapping (design feature) ☐

**Context.** The one genuinely open design area: how declarations become a
grid. Everything downstream implements what this feature pins.
Founder-reviewed like G2.

**Design (proposed — pin here after review).**
- **`value` / `function` → workbook defined names.**
  `DefinedName { name, refersTo }` with `refersTo` = stored-form expression
  text (functions as `LAMBDA(param,…, body)` text — openjsxl carries
  `refersTo` verbatim, so LAMBDA names work in Microsoft 365 Excel).
- **Sheet lines → cells + a defined name each.** A `sheet` block becomes a
  worksheet: column A = line label (text), column B = the formula cell;
  rows follow declaration order. Every line ALSO gets a defined name
  pointing at its cell (`Profit` → `Model!$B$4`), and cross-references
  compile to the *name*, not A1 — the emitted workbook keeps the
  names-first identity and the Name Manager reads like the source file.
  (A `--a1` fallback flag can come later if a consumer needs plain refs.)
- **Tables → real Excel tables.** One worksheet per table (v0.3): header
  row from column names, data rows from the `rows` array constant, formula
  columns filled per-row with their structured-ref formula (Excel's own
  convention — same formula text each row), and `SheetInput.tables` so
  Excel treats it as a ListObject; `Costs[Amount]` references then work
  workbook-wide with zero rewriting.
- **Cached values: none in v0.3** — cells emit formula-only and Excel
  recalculates on open. A task below *verifies* recalc-on-open actually
  happens for formula-only cells via openjsxl (calc-chain/fullCalcOnLoad
  behavior) — if Excel shows stale blanks, the mitigation (emit
  `fullCalcOnLoad` via openjsxl, or upstream a tiny option) is scoped
  here, not discovered in the field.
- **LAMBDA availability caveat** recorded: named-LAMBDA functions need
  Microsoft 365; the README states it and the flagship example avoids
  `function` so the demo opens everywhere.

**Tasks.**
- [ ] Pin the mapping above (founder review of this record)
- [ ] Spike: hand-write the G2 sample's expected `WorkbookInput` literal
      and snapshot it — this becomes F3.3's first fixture
- [ ] Verify recalc-on-open with a formula-only workbook through openjsxl
      in real Excel; record the evidence and the mitigation if needed

---

## F3.2 — Monorepo split ☐

**Context.** The backend is a second package with a dependency (openjsxl);
the zero-dep core must stay provably clean. Mirror openjsxl's anatomy
exactly — proven, and the conventions are documented in its repo.

**Scope (in).** `packages/core` (everything currently in `src/`),
`packages/sheetscript` (facade re-exporting core; later also the xlsx
entry as a subpath), `packages/xlsx` (depends on `openjsxl` only),
`packages/fixtures` (private: `.ss` programs + expected outputs, consumed
as TS source), `examples/` as a workspace member. Wiring:
`tsconfig.base.json` paths mapping package specifiers to source, vitest
aliases (subpath aliases BEFORE bare parents — openjsxl's documented
footgun), tsup per package with `splitting: false`, per-package README +
LICENSE, root scripts running recursively. CI gains a minimum-test-count
gate (port openjsxl's reporter: a test command that can pass with zero
collected tests is banned).

**Tasks.**
- [ ] Move + wire (history-preserving `git mv`); all 151+ tests green
      unchanged
- [ ] Zero-dep CI assertion for core (`"dependencies": {}`)
- [ ] Minimum-test-count reporter ported
- [ ] PUBLISHING.md written (openjsxl's runbook shape: dry-run tarball
      inspection, lock-step versions, changelog-in-publishing)

---

## F3.3 — The xlsx backend ☐

**Context.** IR → `WorkbookInput` → `await writeXlsx(input)` → bytes.
openjsxl gives determinism, typed `invalid-input` rejection, escaping, and
schema order for free; this package's job is the mapping and the
diagnostic translation.

**Scope (in).** `compileToWorkbook(ir): { workbook: WorkbookInput; issues }`
implementing F3.1's mapping; name-legality checks at the boundary
(defined-name rules: ≤255 chars, not cell-shaped — reuse the core's
classifier); openjsxl `invalid-input` errors mapped back to positioned
sheetscript diagnostics where a source span exists; determinism test (same
source → byte-identical output, hash-pinned); annotation touch:
`: percent` → `0.0%` number-format style on the emitted cell (small, high
demo value).

**Tasks.**
- [ ] Mapping implementation (defined names, sheets + line names, tables)
- [ ] Diagnostic translation + name-legality checks
- [ ] Determinism hash test + the F3.1 snapshot fixture
- [ ] Percent/date annotation → number-format styles

---

## F3.4 — Oracle loop ☐

**Context.** Three independent judges so "it works" is evidence, not
opinion: openjsxl's evaluator, openpyxl, and one real Excel per release.

**Scope (in).** For every fixture program: compile → `writeXlsx` →
`openXlsx` → `evaluateWorkbook` (openjsxl/formula) → compare cell values
against `expected.json` committed beside the fixture; openpyxl read-back
(`warnings.simplefilter("error")`) in a throwaway scratch venv — never
in-repo (openjsxl's standing pattern); a RELEASE-EVIDENCE note recording
one real-Excel open + recalc per release (founder performs; the file
records version + screenshot path). Known oracle limit recorded:
openjsxl's evaluator resolves constants + simple ranges from defined names
— fixtures leaning on complex named formulas compare at the cells that ARE
evaluable, and the real-Excel pass covers the rest.

**Tasks.**
- [ ] Fixture layout + `expected.json` convention in `packages/fixtures`
- [ ] Oracle test suite wiring the three judges
- [ ] RELEASE-EVIDENCE.md convention + first recorded run

---

## F3.5 — CLI ☐

**Scope (in).** Bin name decided with G1 (candidate: `sheetc`, the sheet
compiler). Subcommands: `build <file> [--out <path>]`, `check <file>`,
`fmt <file> [--write]`. Zero runtime deps on Node ≥24: `util.parseArgs`,
`util.styleText` for diagnostics rendering (position → line:col with a
caret underline — the CLI is where positioned issues finally get painted).
Exit codes: 0 clean · 1 diagnostics · 2 usage. `--watch` deferred until
someone asks (`node --watch` covers dev).

**Tasks.**
- [ ] `packages/cli` (or a bin inside the facade — decide at F3.2 by
      openjsxl precedent), parseArgs wiring, diagnostic painter
- [ ] Integration tests driving the real binary over fixtures

---

## F3.6 — Examples + README rewrite ☐

**Scope (in).** Numbered `examples/NN-*.mjs` + `.ss` pairs (openjsxl
convention, workspace member, kept working): 01 hello-model (the G2
sample), 02 tables, 03 defined-names-and-functions, 04 a small real
FP&A-ish model. README gains the quick-start win: a ≤15-line model, the
build command, and what opens in Excel — code first, prose second; every
claim traces to a runnable example.

---

## Epic acceptance & execution order

`pnpm -r test` green incl. the oracle suite; the flagship example's
workbook opens in real Excel with live formulas and correct values
(evidence recorded); byte-determinism pinned; G1 closed; packages
publishable per PUBLISHING.md (publishing itself is G3,
founder-triggered).

F3.1 → F3.2 → F3.3 → F3.4 → F3.5 → F3.6 (3.5/3.6 can overlap; nothing
merges before its predecessor's acceptance).
