/**
 * SheetScript's AST — the artifact everything else consumes.
 *
 * Design rules:
 *
 * - **Every field is readonly.** Trees are values; rewrites build new nodes.
 * - **Numbers stay raw lexeme strings** (`{ kind: "number", text: "1.5E+10" }`)
 *   — a JS float never touches a literal. Each evaluation/codegen target
 *   decides its own numeric representation later.
 * - **References are per-axis** (column/row each with its own absolute
 *   flag), so serializing back to `$A$1` forms and future copy/paste
 *   re-anchoring are mechanical.
 * - **Parentheses are not nodes.** The serializer re-derives the minimal
 *   parens from the precedence table, and `parse(serialize(ast))` returns a
 *   structurally identical tree.
 * - **Reference-vs-value typing is not encoded here** (the XLParser paper's
 *   trade-off): `:` over two numbers parses; a later semantic pass refuses
 *   it. Keeps the grammar small and real-world corpora parseable.
 */

import type { SheetScriptIssue } from "./issue";
import type { BinaryOp } from "./precedence";

/**
 * A sheet qualifier: `Sheet1!` → first "Sheet1"; 3-D `Sheet1:Sheet3!` →
 * last non-null; external `[1]Sheet1!` → workbook non-null (bracket text
 * kept verbatim — resolving workbook indices is the caller's business).
 */
export interface SheetPrefix {
	readonly workbook: string | null;
	readonly first: string;
	readonly last: string | null;
}

export interface NumberLiteral {
	readonly kind: "number";
	/** The raw lexeme, exactly as written — e.g. "1.5E+10", ".5", "5.". */
	readonly text: string;
}

export interface StringLiteral {
	readonly kind: "string";
	/** Unescaped content (`""` in source → `"` here). */
	readonly value: string;
}

export interface BooleanLiteral {
	readonly kind: "boolean";
	readonly value: boolean;
}

/** Any error literal except `#REF!`; `code` is canonical uppercase (`#N/A`). */
export interface ErrorLiteral {
	readonly kind: "error";
	readonly code: string;
}

/** `#REF!` — reference-positioned, so it can carry a sheet prefix. */
export interface RefErrorLiteral {
	readonly kind: "refError";
	readonly sheet: SheetPrefix | null;
}

export interface CellRef {
	readonly kind: "cell";
	readonly sheet: SheetPrefix | null;
	readonly column: number;
	readonly columnAbsolute: boolean;
	readonly row: number;
	readonly rowAbsolute: boolean;
}

/** Whole-column reference `A:A` / `$B:$D`. */
export interface ColumnSpanRef {
	readonly kind: "columnSpan";
	readonly sheet: SheetPrefix | null;
	readonly startColumn: number;
	readonly startAbsolute: boolean;
	readonly endColumn: number;
	readonly endAbsolute: boolean;
}

/** Whole-row reference `1:1` / `$3:$7`. */
export interface RowSpanRef {
	readonly kind: "rowSpan";
	readonly sheet: SheetPrefix | null;
	readonly startRow: number;
	readonly startAbsolute: boolean;
	readonly endRow: number;
	readonly endAbsolute: boolean;
}

/** A defined name / named range, optionally sheet-scoped (`Sheet1!MyName`). */
export interface NameRef {
	readonly kind: "name";
	readonly sheet: SheetPrefix | null;
	readonly name: string;
}

export type StructuredKeyword = "#All" | "#Data" | "#Headers" | "#Totals" | "#This Row";

export interface StructuredKeywordItem {
	readonly kind: "keyword";
	readonly keyword: StructuredKeyword;
}

export interface StructuredColumnItem {
	readonly kind: "column";
	/** Unescaped column name (`'#` in source → `#` here). */
	readonly name: string;
}

export interface StructuredColumnRangeItem {
	readonly kind: "columnRange";
	readonly from: string;
	readonly to: string;
}

export type StructuredItem =
	| StructuredKeywordItem
	| StructuredColumnItem
	| StructuredColumnRangeItem;

/**
 * A structured (table) reference. `Table1[]` → items []; `Table1[Col]` →
 * one column item; `[@Col]` → the `#This Row` keyword item then the column
 * (`@` is Excel's documented shorthand for `[#This Row],`); table is null
 * for the bare in-table forms.
 */
export interface StructuredRef {
	readonly kind: "structured";
	readonly table: string | null;
	readonly items: readonly StructuredItem[];
}

/** A signed numeric array element — the one place a sign is part of a constant. */
export interface SignedNumber {
	readonly kind: "unary";
	readonly op: "-" | "+";
	readonly operand: NumberLiteral;
}

/**
 * Array constants hold constants only (Excel's rule — no references, no
 * expressions, no nesting); row lengths are a semantic check, not enforced
 * here.
 */
export type ArrayElement =
	| NumberLiteral
	| SignedNumber
	| StringLiteral
	| BooleanLiteral
	| ErrorLiteral
	| RefErrorLiteral;

export interface ArrayLiteral {
	readonly kind: "array";
	readonly rows: readonly (readonly ArrayElement[])[];
}

/** Prefix `-` / `+` / `@` (implicit intersection). */
export interface Unary {
	readonly kind: "unary";
	readonly op: "-" | "+" | "@";
	readonly operand: Expr;
}

/** Postfix `%` (percent) / `#` (spilled range). */
export interface Postfix {
	readonly kind: "postfix";
	readonly op: "%" | "#";
	readonly operand: Expr;
}

export interface Binary {
	readonly kind: "binary";
	readonly op: BinaryOp;
	readonly left: Expr;
	readonly right: Expr;
}

/** The `:` reference operator — built by the parser, so `A1:INDEX(...)` works. */
export interface RangeJoin {
	readonly kind: "range";
	readonly left: Expr;
	readonly right: Expr;
}

/** The space intersection operator: `B5:B15 C7:C9`. */
export interface IntersectJoin {
	readonly kind: "intersect";
	readonly left: Expr;
	readonly right: Expr;
}

/** The `,` union operator — only ever built inside a plain paren group. */
export interface UnionJoin {
	readonly kind: "union";
	readonly left: Expr;
	readonly right: Expr;
}

/** `args` entries are null for Excel's legal empty arguments: `SUM(1,,2)`. */
export interface Call {
	readonly kind: "call";
	readonly name: string;
	readonly args: readonly (Expr | null)[];
}

/** A call expression invoked again: `LAMBDA(x,x+1)(5)`. */
export interface Invoke {
	readonly kind: "invoke";
	readonly callee: Expr;
	readonly args: readonly (Expr | null)[];
}

export type Expr =
	| NumberLiteral
	| StringLiteral
	| BooleanLiteral
	| ErrorLiteral
	| RefErrorLiteral
	| ArrayLiteral
	| CellRef
	| ColumnSpanRef
	| RowSpanRef
	| NameRef
	| StructuredRef
	| Unary
	| Postfix
	| Binary
	| RangeJoin
	| IntersectJoin
	| UnionJoin
	| Call
	| Invoke;

export type ParseResult =
	| { readonly ok: true; readonly ast: Expr }
	| { readonly ok: false; readonly issue: SheetScriptIssue };
