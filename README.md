# sheetscript

The Excel formula language as data — a hand-written lexer, Pratt parser and
canonical serializer in TypeScript. Zero dependencies.

**Status: 0.1 (expression core).** Parsing and serializing the canonical
(US / stored-file) Excel grammar is the whole surface today. It is the
foundation of something bigger: a high-level *language* for spreadsheet
models — named values, functions, tables and sheets as git-diffable source
files that compile to working `.xlsx` workbooks (via
[openjsxl](https://github.com/joaquimserafim/openjsxl)). The plan lives in
[ROADMAP.md](ROADMAP.md) and [IMPLEMENTATION.md](IMPLEMENTATION.md).

```ts
import { parseFormula, serializeFormula } from "sheetscript";

const result = parseFormula("=-2^2");
// { ok: true, ast: { kind: "binary", op: "^",
//     left: { kind: "unary", op: "-", operand: { kind: "number", text: "2" } },
//     right: { kind: "number", text: "2" } } }
// …because Excel really does say -2^2 = 4.

if (result.ok) {
	serializeFormula(result.ast); // "=-2^2"
}
```

Failures are values, never throws — positioned at the exact span of the
original text, with messages that teach:

```ts
parseFormula("=A1,B1");
// { ok: false, issue: { message: "A union needs its own parentheses — write (A1,B1)",
//                       position: 3, length: 1 } }
```

## What it handles

- **Excel's real operator table**, quirks included: unary minus above `^`
  (`-2^2` = 4), left-associative `^` (`2^3^2` = 64), postfix `%` and `#`,
  prefix `@`, concatenation `&`, chained comparisons.
- **The three reference operators**: range `:` (so `A1:INDEX(B1:B10,3)`
  parses), space intersection (`B5:B15 C7:C9` — whitespace synthesized into
  an operator only between reference operands), and union `,` inside parens.
- **References**: per-axis `$` anchors, whole-column `A:A` / whole-row
  `1:1`, quoted sheet names with `''` escapes, 3-D spans
  `Sheet1:Sheet3!A1`, external-workbook prefixes `[1]Sheet1!A1`, `#REF!` as
  a first-class reference token, and the real grid bounds deciding
  cell-vs-name (`AAA1` is a cell, `XFE1` is a name).
- **Structured table references**: `Table1[Col]`, `Table1[]`,
  `[@Col]`, `[[#Headers],[Col]]`, `[[From]:[To]]`, with the `'` escape
  rules, parsed into typed items.
- **Modern grammar**: `LET`, `LAMBDA` including immediate invocation
  `LAMBDA(x,x+1)(5)`, spilled ranges `A2#`, implicit intersection `@`,
  `_xlfn.`-prefixed stored names.
- **Array constants** `{1,2;3,4}` (constants only, signed numbers allowed —
  Excel's rule).
- **Canonical round trip**: `parseFormula(serializeFormula(ast))` returns a
  structurally identical tree; serialization re-derives minimal parentheses
  from the one precedence table. Numbers stay raw lexeme strings end to end
  — a JS float never touches a literal.

## Known v0 limits (deliberate)

- Canonical separators only (`,` args, `.` decimals). The locale seam exists
  (`Separators` is injected) but only the canonical pack ships.
- No R1C1 entry mode, no bang references (`!A1`), no DDE.
- `SUM (A1)` — a space between a name and `(` — parses as an intersection
  with a named range, not a call (the stored form never has that space).
- Only call expressions can be invoked (`(LAMBDA(...))(5)` with wrapping
  parens is refused; `LAMBDA(...)(5)` works).
- Reference-vs-value typing is a later semantic pass: `(1):(2)` parses.

## Development

Node ≥ 24, pnpm.

```
pnpm install
pnpm check      # biome lint + format
pnpm typecheck  # tsc, strict
pnpm test       # vitest
pnpm build      # tsup → dist/
```

## References

Built from the primary sources, not from other engines' code:
Microsoft's operator-precedence documentation, the [MS-XLSX]/ECMA-376
stored-formula grammar, and the Aivaloglou–Hoepelman–Hermans spreadsheet
grammar (XLParser) — validated against millions of real formulas — plus
design lessons from permissively-licensed engines (IronCalc,
fast-formula-parser). No GPL code was read or borrowed.

## License

MIT
