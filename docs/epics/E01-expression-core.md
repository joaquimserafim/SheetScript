# E01 · Expression core (0.1) — ☑ built 2026-08-15

**Epic goal.** The real Excel formula grammar in TypeScript, verified against
primary sources (Microsoft precedence docs, the [MS-XLSX] ABNF, the XLParser
corpus grammar); no GPL code read. This is the foundation every later layer
consumes: the statement grammar hosts its expressions, the xlsx backend
serializes its ASTs, the LSP maps its positioned issues to diagnostics.

**Governing decisions:** [IMPLEMENTATION.md](../../IMPLEMENTATION.md)
project-wide decisions 7 (semantics), 9 (zero deps), 10 (no export-name
collisions with openjsxl).

## As built

- **Lexer** (`src/lex.ts`): hand-written; `hadSpaceBefore` on every token
  (the intersection operator's raw material); cell-vs-name decided by the
  real grid bounds on whole identifier runs (`AAA1` cell, `XFE1` name);
  sheet prefixes as one token ending at `!` (unquoted, `''`-escaped quoted,
  3-D `Sheet1:Sheet3!`, workbook `[1]…!`); whole-column `A:A` / whole-row
  `1:1` span tokens; error literals from a known set + open-ended fallback
  with `#REF!` as its own kind; structured references lexed whole as
  balanced-bracket tokens; separators injected (`Separators`, canonical pack
  only — the locale seam exists from day one).
- **Parser** (`src/parse.ts`) over the one binding-power table
  (`src/precedence.ts`): `-2^2 = 4` (unary minus above `^`), left-assoc `^`
  (`2^3^2 = 64`), postfix `%`/`#`, prefix `@`, space-intersection synthesis,
  union `,` only inside plain paren groups, LAMBDA invocation
  `LAMBDA(x,x+1)(5)`, empty args `SUM(1,,2)` as `null`.
- **AST** (`src/ast.ts`): readonly discriminated unions; per-axis
  references; numbers as raw lexeme strings (no JS float touches a
  literal); array constants constant-only with signed numeric elements.
- **Structured-reference interior parser** (`src/structured.ts`): columns,
  the five item keywords, `@` sugar, column ranges, `'` escaping.
- **Canonical serializer** (`src/serialize.ts`): minimal parens re-derived
  from the same table; sheet quoting by need; union spine flattening;
  `parseFormula(serializeFormula(ast)) ≡ ast`.
- **Issues** (`src/issue.ts`): positioned teaching refusals as values;
  `tryRun` is the one sanctioned catch.
- **Tests:** 151 across 6 suites, incl. the quirks corpus and a 64-formula
  round-trip + fixed-point suite. Toolchain mirrors openjsxl (strict
  tsconfig incl. `noUncheckedIndexedAccess`, biome, tsup, CI).

## Known deliberate limits

Canonical separators only; no R1C1, bang references, or DDE; `SUM (A1)`
with a space parses as intersection with a named range (stored form never
has the space); only call expressions are invokable; reference-vs-value
typing deferred to the semantic layer. Recorded in the README.

## Acceptance

✅ met — biome / tsc / vitest / tsup all green; corpora in CI.
