/**
 * The Pratt parser: tokens → AST, with Excel's quirks by construction.
 *
 * The binding-power table lives in `precedence.ts`; the decisions that are
 * not table-shaped are made here:
 *
 * - **Intersection synthesis.** There is no whitespace token; when the next
 *   token could start a reference, carries `hadSpaceBefore`, and the
 *   current left side is reference-shaped, the space between them IS the
 *   intersection operator. One lookahead decision, per the XLParser paper's
 *   analysis of the ambiguity.
 * - **Union `,` only inside a plain paren group** — never bare at top level
 *   and never in argument lists (`SUM((A1,A2),1)` works; `=A1,B1` refuses
 *   with a teaching message). This is XLParser's corpus-validated choice.
 * - **Lambda invocation** `LAMBDA(x,x+1)(5)`: an argument list directly
 *   (no space) after a call expression invokes its result.
 * - **Empty arguments are real**: `SUM(1,,2)` carries `null` in `args`.
 * - **Array constants hold constants only**; a sign is allowed on a numeric
 *   element — the one place a sign is part of a constant.
 *
 * Refusals are positioned, first-issue-wins, and never thrown to callers.
 */

import type { ArrayElement, Expr, ParseResult, SheetPrefix } from "./ast";
import { bail, tryRun } from "./issue";
import { lex } from "./lex";
import {
	binaryOpOf,
	INFIX_BP,
	INTERSECT_BP,
	INVOKE_BP,
	POSTFIX_BP,
	PREFIX_BP,
	RANGE_BP,
	UNION_BP,
} from "./precedence";
import { parseStructuredSpec } from "./structured";
import { CANONICAL_SEPARATORS, type Separators, type Token } from "./tokens";

interface State {
	readonly text: string;
	readonly tokens: readonly Token[];
	/** Fallback for out-of-range peeks; the lexed stream ends with its own. */
	readonly end: Token;
	index: number;
}

function peek(s: State): Token {
	return s.tokens[s.index] ?? s.end;
}

function next(s: State): Token {
	const t = peek(s);
	if (t.kind !== "end") {
		s.index += 1;
	}
	return t;
}

function tokenText(s: State, t: Token): string {
	return t.kind === "end"
		? "the end of the formula"
		: `"${s.text.slice(t.position, t.position + t.length)}"`;
}

/**
 * Parse a formula (with or without the leading `=`) into an AST. Never
 * throws: refusals come back as a positioned issue.
 */
export function parseFormula(
	text: string,
	separators: Separators = CANONICAL_SEPARATORS,
): ParseResult {
	const lexed = lex(text, separators);
	if (!lexed.ok) {
		return lexed;
	}
	const result = tryRun(() => {
		const s: State = {
			text,
			tokens: lexed.tokens,
			end: { kind: "end", position: text.length, length: 0, hadSpaceBefore: false },
			index: 0,
		};
		const head = peek(s);
		if (head.kind === "operator" && head.op === "=") {
			s.index += 1;
		}
		const ast = parseExpr(s, 0, false);
		const trailing = peek(s);
		if (trailing.kind !== "end") {
			if (trailing.kind === "comma") {
				bail(
					"A union needs its own parentheses — write (A1,B1)",
					trailing.position,
					trailing.length,
				);
			}
			bail(`Unexpected ${tokenText(s, trailing)}`, trailing.position, trailing.length);
		}
		return ast;
	});
	if (!result.ok) {
		return result;
	}
	return { ok: true, ast: result.value };
}

function parseExpr(s: State, minBp: number, inGroup: boolean): Expr {
	let left = parseOperand(s, inGroup);
	for (;;) {
		const t = peek(s);
		if (t.kind === "operator") {
			if (t.op === ":") {
				if (RANGE_BP < minBp) {
					break;
				}
				s.index += 1;
				left = { kind: "range", left, right: parseExpr(s, RANGE_BP + 1, inGroup) };
				continue;
			}
			if (t.op === "%" || t.op === "#") {
				if (POSTFIX_BP < minBp) {
					break;
				}
				s.index += 1;
				left = { kind: "postfix", op: t.op, operand: left };
				continue;
			}
			const op = binaryOpOf(t.op);
			if (op !== null) {
				const bp = INFIX_BP[op];
				if (bp < minBp) {
					break;
				}
				s.index += 1;
				left = { kind: "binary", op, left, right: parseExpr(s, bp + 1, inGroup) };
				continue;
			}
			// A prefix-only operator (`@`) in infix position: let the caller's
			// trailing check report it at the right spot.
			break;
		}
		if (
			t.kind === "openParen" &&
			!t.hadSpaceBefore &&
			(left.kind === "call" || left.kind === "invoke")
		) {
			if (INVOKE_BP < minBp) {
				break;
			}
			s.index += 1;
			left = { kind: "invoke", callee: left, args: parseArgs(s) };
			continue;
		}
		if (t.kind === "comma" && inGroup) {
			if (UNION_BP < minBp) {
				break;
			}
			s.index += 1;
			left = { kind: "union", left, right: parseExpr(s, UNION_BP + 1, inGroup) };
			continue;
		}
		if (t.hadSpaceBefore && canStartReference(t) && isReferenceShaped(left)) {
			if (INTERSECT_BP < minBp) {
				break;
			}
			left = {
				kind: "intersect",
				left,
				right: parseExpr(s, INTERSECT_BP + 1, inGroup),
			};
			continue;
		}
		break;
	}
	return left;
}

function parseOperand(s: State, inGroup: boolean): Expr {
	const t = next(s);
	// Prefix operators sit outside the switch so the `bail` (a `never`
	// return the linter cannot see through) is not read as a fallthrough.
	if (t.kind === "operator") {
		if (t.op === "-" || t.op === "+" || t.op === "@") {
			return { kind: "unary", op: t.op, operand: parseExpr(s, PREFIX_BP, inGroup) };
		}
		bail(`Expected a value, found ${tokenText(s, t)}`, t.position, t.length);
	}
	switch (t.kind) {
		case "number":
			return { kind: "number", text: t.text };
		case "string":
			return { kind: "string", value: t.value };
		case "boolean":
			return { kind: "boolean", value: t.value };
		case "error":
			return { kind: "error", code: t.code };
		case "refError":
			return { kind: "refError", sheet: null };
		case "cell":
			return {
				kind: "cell",
				sheet: null,
				column: t.column,
				columnAbsolute: t.columnAbsolute,
				row: t.row,
				rowAbsolute: t.rowAbsolute,
			};
		case "columnSpan":
			return {
				kind: "columnSpan",
				sheet: null,
				startColumn: t.startColumn,
				startAbsolute: t.startAbsolute,
				endColumn: t.endColumn,
				endAbsolute: t.endAbsolute,
			};
		case "rowSpan":
			return {
				kind: "rowSpan",
				sheet: null,
				startRow: t.startRow,
				startAbsolute: t.startAbsolute,
				endRow: t.endRow,
				endAbsolute: t.endAbsolute,
			};
		case "name":
			return { kind: "name", sheet: null, name: t.name };
		case "func":
			return { kind: "call", name: t.name, args: parseArgs(s) };
		case "sheet":
			return attachSheet(s, {
				workbook: t.workbook,
				first: t.first,
				last: t.last,
			});
		case "structured":
			return {
				kind: "structured",
				table: t.table,
				items: parseStructuredSpec(t.inner, t.innerPosition),
			};
		case "openParen": {
			const inner = parseExpr(s, 0, true);
			const close = next(s);
			if (close.kind !== "closeParen") {
				bail(`Expected ) — found ${tokenText(s, close)}`, close.position, close.length);
			}
			return inner;
		}
		case "openBrace":
			return parseArray(s);
		default:
			bail(`Expected a value, found ${tokenText(s, t)}`, t.position, t.length);
	}
}

/** A reference must follow a sheet prefix: `Sheet1!A1`, `Sheet1!MyName`, `Sheet1!#REF!`. */
function attachSheet(s: State, sheet: SheetPrefix): Expr {
	const t = next(s);
	switch (t.kind) {
		case "cell":
			return {
				kind: "cell",
				sheet,
				column: t.column,
				columnAbsolute: t.columnAbsolute,
				row: t.row,
				rowAbsolute: t.rowAbsolute,
			};
		case "columnSpan":
			return {
				kind: "columnSpan",
				sheet,
				startColumn: t.startColumn,
				startAbsolute: t.startAbsolute,
				endColumn: t.endColumn,
				endAbsolute: t.endAbsolute,
			};
		case "rowSpan":
			return {
				kind: "rowSpan",
				sheet,
				startRow: t.startRow,
				startAbsolute: t.startAbsolute,
				endRow: t.endRow,
				endAbsolute: t.endAbsolute,
			};
		case "name":
			return { kind: "name", sheet, name: t.name };
		case "refError":
			return { kind: "refError", sheet };
		default:
			bail(
				`Expected a reference after the sheet name, found ${tokenText(s, t)}`,
				t.position,
				t.length,
			);
	}
}

/** The opening paren was consumed by the func token (or the invoke step). */
function parseArgs(s: State): (Expr | null)[] {
	const args: (Expr | null)[] = [];
	if (peek(s).kind === "closeParen") {
		s.index += 1;
		return args;
	}
	let expectArg = true;
	for (;;) {
		const t = peek(s);
		if (t.kind === "closeParen") {
			if (expectArg) {
				args.push(null);
			}
			s.index += 1;
			return args;
		}
		if (t.kind === "comma") {
			if (expectArg) {
				args.push(null);
			}
			s.index += 1;
			expectArg = true;
			continue;
		}
		if (!expectArg) {
			bail(`Expected , or ) — found ${tokenText(s, t)}`, t.position, t.length);
		}
		args.push(parseExpr(s, 0, false));
		expectArg = false;
	}
}

function parseArray(s: State): Expr {
	const rows: (readonly ArrayElement[])[] = [];
	let row: ArrayElement[] = [];
	for (;;) {
		row.push(parseArrayElement(s));
		const t = next(s);
		if (t.kind === "comma") {
			continue;
		}
		if (t.kind === "semicolon") {
			rows.push(row);
			row = [];
			continue;
		}
		if (t.kind === "closeBrace") {
			rows.push(row);
			return { kind: "array", rows };
		}
		bail(`Expected , ; or } — found ${tokenText(s, t)}`, t.position, t.length);
	}
}

function parseArrayElement(s: State): ArrayElement {
	const t = next(s);
	if (t.kind === "operator" && (t.op === "-" || t.op === "+")) {
		const num = next(s);
		if (num.kind !== "number") {
			bail(
				`Expected a number after "${t.op}" in the array constant`,
				num.position,
				num.length,
			);
		}
		return { kind: "unary", op: t.op, operand: { kind: "number", text: num.text } };
	}
	switch (t.kind) {
		case "number":
			return { kind: "number", text: t.text };
		case "string":
			return { kind: "string", value: t.value };
		case "boolean":
			return { kind: "boolean", value: t.value };
		case "error":
			return { kind: "error", code: t.code };
		case "refError":
			return { kind: "refError", sheet: null };
		default:
			bail(
				`Array constants hold only numbers, text, TRUE/FALSE and errors — found ${tokenText(s, t)}`,
				t.position,
				t.length,
			);
	}
}

/** Could this token begin a reference operand? (The intersection lookahead.) */
function canStartReference(t: Token): boolean {
	switch (t.kind) {
		case "cell":
		case "columnSpan":
		case "rowSpan":
		case "name":
		case "sheet":
		case "structured":
		case "refError":
		case "func":
		case "openParen":
			return true;
		default:
			return false;
	}
}

/**
 * Is this node reference-shaped enough to be an intersection operand?
 * Deliberately syntactic — calls count because reference-returning
 * functions (`INDEX`, `OFFSET`, …) are legal operands; a value-returning
 * call in that position is the semantic layer's refusal, not the parser's.
 */
function isReferenceShaped(e: Expr): boolean {
	switch (e.kind) {
		case "cell":
		case "columnSpan":
		case "rowSpan":
		case "name":
		case "refError":
		case "structured":
		case "range":
		case "intersect":
		case "union":
		case "call":
		case "invoke":
			return true;
		default:
			return false;
	}
}
