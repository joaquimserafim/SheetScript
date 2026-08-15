/**
 * SheetScript — the Excel formula language as data.
 *
 * A hand-written lexer, Pratt parser and canonical serializer for the
 * canonical (US / stored-file) Excel formula grammar: typed readonly ASTs,
 * positioned teaching refusals instead of throws, and the round-trip
 * property `parseFormula(serializeFormula(ast))` ≡ `ast` pinned in tests.
 *
 * Parsing and serializing is the whole surface today. Evaluation, Google
 * Sheets dialect switches, locale packs, and compilation backends (JS, SQL)
 * are planned layers that consume these ASTs — see the README.
 */

export { columnLettersFromNumber, columnNumberFromLetters, MAX_COLUMN, MAX_ROW } from "./a1";
export type {
	ArrayElement,
	ArrayLiteral,
	Binary,
	BooleanLiteral,
	Call,
	CellRef,
	ColumnSpanRef,
	ErrorLiteral,
	Expr,
	IntersectJoin,
	Invoke,
	NameRef,
	NumberLiteral,
	ParseResult,
	Postfix,
	RangeJoin,
	RefErrorLiteral,
	RowSpanRef,
	SheetPrefix,
	SignedNumber,
	StringLiteral,
	StructuredItem,
	StructuredKeyword,
	StructuredRef,
	Unary,
	UnionJoin,
} from "./ast";
export type { SheetScriptIssue } from "./issue";
export type { LexResult } from "./lex";
export { lex } from "./lex";
export { parseFormula } from "./parse";
export type { BinaryOp } from "./precedence";
export { serializeFormula } from "./serialize";
export { escapeColumnName, parseStructuredSpec } from "./structured";
export type { Separators, Token } from "./tokens";
export { CANONICAL_SEPARATORS } from "./tokens";
