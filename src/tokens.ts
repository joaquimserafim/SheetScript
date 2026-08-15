/**
 * SheetScript's token model + separator configuration.
 *
 * Two decisions live here:
 *
 * - **Separators are injected, not constants.** Only the canonical (US /
 *   stored-file) pack ships today, but locale retrofits are the documented
 *   regret of every spreadsheet engine that tried, so the seam exists from
 *   day one. Inside an xlsx file formulas are ALWAYS canonical; locale packs
 *   matter only for user-typed input.
 * - **`hadSpaceBefore` on every token.** Whitespace is trivia everywhere
 *   except between two reference operands, where it IS Excel's intersection
 *   operator (`=B5:B15 C7:C9`). The lexer records the fact; the parser
 *   decides what it means.
 */

export interface Separators {
	/** Argument separator inside call argument lists (canonical `,`). */
	readonly arg: string;
	/** Decimal separator inside number literals (canonical `.`). */
	readonly decimal: string;
	/** Array-constant column separator (canonical `,`). */
	readonly arrayColumn: string;
	/** Array-constant row separator (canonical `;`). */
	readonly arrayRow: string;
}

/** The stored-file (US) form — what lives inside an xlsx `<f>` element. */
export const CANONICAL_SEPARATORS: Separators = {
	arg: ",",
	decimal: ".",
	arrayColumn: ",",
	arrayRow: ";",
};

export type OperatorText =
	| "+"
	| "-"
	| "*"
	| "/"
	| "^"
	| "&"
	| "="
	| "<>"
	| "<"
	| "<="
	| ">"
	| ">="
	| "%"
	| "#"
	| "@"
	| ":";

interface TokenBase {
	/** Character offset into the original formula text. */
	readonly position: number;
	readonly length: number;
	/** Whitespace preceded this token — the intersection operator's raw material. */
	readonly hadSpaceBefore: boolean;
}

/** Number literals keep their raw lexeme — never a JS float. */
export interface NumberToken extends TokenBase {
	readonly kind: "number";
	readonly text: string;
}

/** `value` is the unescaped content (`""` → `"`). */
export interface StringToken extends TokenBase {
	readonly kind: "string";
	readonly value: string;
}

export interface BooleanToken extends TokenBase {
	readonly kind: "boolean";
	readonly value: boolean;
}

/** Any error literal EXCEPT `#REF!`; `code` is canonical uppercase. */
export interface ErrorToken extends TokenBase {
	readonly kind: "error";
	readonly code: string;
}

/**
 * `#REF!` is its own kind: unlike the other errors it appears INSIDE
 * reference positions — `Sheet1!#REF!`, `SUM(A1:#REF!)` — so the parser
 * needs to tell it apart.
 */
export interface RefErrorToken extends TokenBase {
	readonly kind: "refError";
}

/** Per-axis A1 cell: `$B$2` → column 2 (absolute), row 2 (absolute). */
export interface CellToken extends TokenBase {
	readonly kind: "cell";
	readonly column: number;
	readonly columnAbsolute: boolean;
	readonly row: number;
	readonly rowAbsolute: boolean;
}

/** Whole-column span `A:A` / `$B:$D` — one token, or it would lex as names. */
export interface ColumnSpanToken extends TokenBase {
	readonly kind: "columnSpan";
	readonly startColumn: number;
	readonly startAbsolute: boolean;
	readonly endColumn: number;
	readonly endAbsolute: boolean;
}

/** Whole-row span `1:1` / `$3:$7` — one token, or it would lex as numbers. */
export interface RowSpanToken extends TokenBase {
	readonly kind: "rowSpan";
	readonly startRow: number;
	readonly startAbsolute: boolean;
	readonly endRow: number;
	readonly endAbsolute: boolean;
}

/** A defined name — anything identifier-shaped that isn't a cell or TRUE/FALSE. */
export interface NameToken extends TokenBase {
	readonly kind: "name";
	readonly name: string;
}

/**
 * A function head: a name IMMEDIATELY followed by `(` — the paren is part
 * of the token (XLParser's disambiguation; the stored form never has a
 * space here). `FOO` is a name; `FOO(` starts a call.
 */
export interface FuncToken extends TokenBase {
	readonly kind: "func";
	readonly name: string;
}

/**
 * A sheet prefix INCLUDING the terminating `!`, as one token — `Sheet1!`,
 * `'My Sheet'!`, 3-D `Sheet1:Sheet3!` (`last` non-null), external
 * `[1]Sheet1!` / `'[2]My Sheet'!` (`workbook` non-null, text kept verbatim).
 */
export interface SheetToken extends TokenBase {
	readonly kind: "sheet";
	readonly workbook: string | null;
	readonly first: string;
	readonly last: string | null;
}

/**
 * A structured (table) reference, lexed whole as one balanced-bracket
 * token: `Table1[Col]` → table "Table1", inner "Col"; bare `[@Col]` →
 * table null. The interior sub-grammar is parsed later (`structured.ts`);
 * `innerPosition` maps its issues back to the original text.
 */
export interface StructuredToken extends TokenBase {
	readonly kind: "structured";
	readonly table: string | null;
	readonly inner: string;
	readonly innerPosition: number;
}

export interface OperatorToken extends TokenBase {
	readonly kind: "operator";
	readonly op: OperatorText;
}

export interface PunctToken extends TokenBase {
	readonly kind: "comma" | "semicolon" | "openParen" | "closeParen" | "openBrace" | "closeBrace";
}

export interface EndToken extends TokenBase {
	readonly kind: "end";
}

export type Token =
	| NumberToken
	| StringToken
	| BooleanToken
	| ErrorToken
	| RefErrorToken
	| CellToken
	| ColumnSpanToken
	| RowSpanToken
	| NameToken
	| FuncToken
	| SheetToken
	| StructuredToken
	| OperatorToken
	| PunctToken
	| EndToken;
