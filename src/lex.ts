/**
 * The hand-written lexer: formula text → positioned tokens.
 *
 * Excel's hard tokens are contextual, not lexical, and each gets one
 * deliberate treatment here:
 *
 * - **Whitespace** is never a token; every token records `hadSpaceBefore`
 *   and the parser synthesizes the intersection operator from it.
 * - **Cell vs name** is decided by the real grid bounds on the WHOLE
 *   identifier run: `AAA1` is a cell, `XFE1` and `A1B` are names (Excel
 *   classifies the same way — `=A01` and `=XFE1` are `#NAME?`, not refs).
 * - **Sheet prefixes** (incl. quoted, 3-D, and `[workbook]` forms) are one
 *   token ending at `!` — the only way to keep sheet names from colliding
 *   with everything else.
 * - **Whole-column `A:A` / whole-row `1:1` spans** are single tokens; a
 *   bounded `A1`-style range is NOT (it is the `:` operator over two cell
 *   tokens, which is what lets `A1:INDEX(...)` and `A1:#REF!` parse).
 * - **Error literals** are matched from a known set plus an open-ended
 *   fallback; `#REF!` gets its own kind. A `#` that starts no error is the
 *   spilled-range operator.
 * - **Structured references** are lexed whole as one balanced-bracket token
 *   (`'` escapes); the interior is parsed by `structured.ts`.
 */

import { columnNumberFromLetters, MAX_ROW } from "./a1";
import { bail, type SheetScriptIssue, tryRun } from "./issue";
import { CANONICAL_SEPARATORS, type OperatorText, type Separators, type Token } from "./tokens";

export type LexResult =
	| { readonly ok: true; readonly tokens: readonly Token[] }
	| { readonly ok: false; readonly issue: SheetScriptIssue };

/** Identifier runs: unicode letters, `_`, `\` start; adds digits `.` `?` after. */
const NAME_RUN = /^[\p{L}_\\][\p{L}\p{N}_.\\?]*/u;
/** Single-char membership test for run continuation (boundary checks). */
const NAME_CONTINUE = /[\p{L}\p{N}_.\\?]/u;
const CELL = /^(\$?)([A-Za-z]{1,3})(\$?)([1-9][0-9]{0,6})/;
const COLUMN_SPAN = /^(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})/;
const ROW_SPAN = /^(\$?)([1-9][0-9]{0,6}):(\$?)([1-9][0-9]{0,6})/;
const WORKBOOK_PREFIX = /^\[([^\]]+)\]/;
/**
 * The known error set ([MS-XLSX] + XLParser) with an open-ended fallback for
 * the modern display errors (`#SPILL!`, `#CALC!`, `#BLOCKED!`, …). `#N/A`
 * and `#GETTING_DATA` need explicit alternatives — no closing `!`/`?`.
 */
const ERROR_LITERAL =
	/^#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|GETTING_DATA|[A-Za-z0-9_]+[!?])/i;

function escapeForRegExp(s: string): string {
	return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildNumberPattern(decimal: string): RegExp {
	const d = escapeForRegExp(decimal);
	// `1`, `1.5`, `.5`, `5.`, `1.5E+10`, `2e-3` — always unsigned: a sign is
	// the unary operator (except inside array constants, the parser's business).
	return new RegExp(`^(?:[0-9]+(?:${d}[0-9]*)?|${d}[0-9]+)(?:[eE][+-]?[0-9]+)?`);
}

function singleOperator(ch: string): OperatorText | null {
	switch (ch) {
		case "+":
		case "-":
		case "*":
		case "/":
		case "^":
		case "&":
		case "=":
		case "<":
		case ">":
		case ":":
		case "%":
		case "@":
			return ch;
		default:
			return null;
	}
}

export function lex(text: string, separators: Separators = CANONICAL_SEPARATORS): LexResult {
	const result = tryRun(() => scan(text, separators));
	if (!result.ok) {
		return result;
	}
	return { ok: true, tokens: result.value };
}

function scan(text: string, separators: Separators): Token[] {
	const tokens: Token[] = [];
	const numberPattern = buildNumberPattern(separators.decimal);
	let pos = 0;
	let hadSpace = false;

	const isNameContinueAt = (at: number): boolean =>
		at < text.length && NAME_CONTINUE.test(text.charAt(at));

	while (pos < text.length) {
		const ch = text.charAt(pos);
		if (ch === " " || ch === "\t" || ch === "\r" || ch === "\n") {
			pos += 1;
			hadSpace = true;
			continue;
		}
		const start = pos;
		const rest = text.slice(pos);
		const base = (end: number) => ({
			position: start,
			length: end - start,
			hadSpaceBefore: hadSpace,
		});
		const emit = (token: Token): void => {
			tokens.push(token);
			pos = token.position + token.length;
			hadSpace = false;
		};

		// Strings: double-quoted, the only escape is a doubled quote.
		if (ch === '"') {
			const s = scanString(text, pos);
			emit({ kind: "string", value: s.value, ...base(s.end) });
			continue;
		}

		// Quoted sheet prefixes: 'My Sheet'! / '[2]My Sheet'! / 'Jan:Dec'!
		if (ch === "'") {
			const sheet = scanQuotedSheet(text, pos);
			emit({
				kind: "sheet",
				workbook: sheet.workbook,
				first: sheet.first,
				last: sheet.last,
				...base(sheet.end),
			});
			continue;
		}

		// Error literals, else the spilled-range operator #.
		if (ch === "#") {
			const m = ERROR_LITERAL.exec(rest);
			if (m !== null) {
				const code = m[0].toUpperCase();
				const end = pos + m[0].length;
				if (code === "#REF!") {
					emit({ kind: "refError", ...base(end) });
				} else {
					emit({ kind: "error", code, ...base(end) });
				}
				continue;
			}
			emit({ kind: "operator", op: "#", ...base(pos + 1) });
			continue;
		}

		// Digits: whole-row span 1:1 first (one token, or it lexes as two
		// numbers around an operator), then plain numbers.
		if (ch >= "0" && ch <= "9") {
			const span = ROW_SPAN.exec(rest);
			if (
				span !== null &&
				!isNameContinueAt(pos + span[0].length) &&
				text.charAt(pos + span[0].length) !== "$"
			) {
				const startRow = Number.parseInt(span[2] ?? "", 10);
				const endRow = Number.parseInt(span[4] ?? "", 10);
				if (startRow <= MAX_ROW && endRow <= MAX_ROW) {
					emit({
						kind: "rowSpan",
						startRow,
						startAbsolute: span[1] === "$",
						endRow,
						endAbsolute: span[3] === "$",
						...base(pos + span[0].length),
					});
					continue;
				}
			}
			const num = numberPattern.exec(rest);
			if (num !== null) {
				emit({ kind: "number", text: num[0], ...base(pos + num[0].length) });
				continue;
			}
		}

		// A decimal-separator-led number: .5
		if (ch === separators.decimal && /[0-9]/.test(text.charAt(pos + 1))) {
			const num = numberPattern.exec(rest);
			if (num !== null) {
				emit({ kind: "number", text: num[0], ...base(pos + num[0].length) });
				continue;
			}
		}

		// $-anchored references: $A$1, $B:$D, $3:$7.
		if (ch === "$") {
			const spanToken = tryReferenceToken(text, pos, rest, isNameContinueAt);
			if (spanToken !== null) {
				emit({ ...spanToken.token, ...base(spanToken.end) });
				continue;
			}
			bail(`Unexpected "$"`, pos, 1);
		}

		// Identifier-shaped: columns spans, cells, sheet prefixes, function
		// heads, table references, booleans, names — in that order.
		if (NAME_RUN.test(rest)) {
			const refToken = tryReferenceToken(text, pos, rest, isNameContinueAt);
			if (refToken !== null) {
				emit({ ...refToken.token, ...base(refToken.end) });
				continue;
			}
			const sheet = tryFinishSheet(text, pos, null);
			if (sheet !== null) {
				emit({
					kind: "sheet",
					workbook: sheet.workbook,
					first: sheet.first,
					last: sheet.last,
					...base(sheet.end),
				});
				continue;
			}
			const runMatch = NAME_RUN.exec(rest);
			if (runMatch === null) {
				bail(`Unexpected character "${ch}"`, pos, 1);
			}
			const run = runMatch[0];
			const afterRun = pos + run.length;
			const next = text.charAt(afterRun);
			if (next === "(") {
				emit({ kind: "func", name: run, ...base(afterRun + 1) });
				continue;
			}
			if (next === "[") {
				const st = scanStructured(text, afterRun);
				emit({
					kind: "structured",
					table: run,
					inner: st.inner,
					innerPosition: st.innerPosition,
					...base(st.end),
				});
				continue;
			}
			const upper = run.toUpperCase();
			if (upper === "TRUE" || upper === "FALSE") {
				emit({ kind: "boolean", value: upper === "TRUE", ...base(afterRun) });
				continue;
			}
			emit({ kind: "name", name: run, ...base(afterRun) });
			continue;
		}

		// Bracket-led: [1]Sheet1! external prefix, else a bare table reference.
		if (ch === "[") {
			const wb = WORKBOOK_PREFIX.exec(rest);
			if (wb !== null) {
				const sheet = tryFinishSheet(text, pos + wb[0].length, wb[1] ?? "");
				if (sheet !== null) {
					emit({
						kind: "sheet",
						workbook: sheet.workbook,
						first: sheet.first,
						last: sheet.last,
						...base(sheet.end),
					});
					continue;
				}
			}
			const st = scanStructured(text, pos);
			emit({
				kind: "structured",
				table: null,
				inner: st.inner,
				innerPosition: st.innerPosition,
				...base(st.end),
			});
			continue;
		}

		if (ch === separators.arg) {
			emit({ kind: "comma", ...base(pos + 1) });
			continue;
		}
		if (ch === separators.arrayRow) {
			emit({ kind: "semicolon", ...base(pos + 1) });
			continue;
		}
		if (ch === "(") {
			emit({ kind: "openParen", ...base(pos + 1) });
			continue;
		}
		if (ch === ")") {
			emit({ kind: "closeParen", ...base(pos + 1) });
			continue;
		}
		if (ch === "{") {
			emit({ kind: "openBrace", ...base(pos + 1) });
			continue;
		}
		if (ch === "}") {
			emit({ kind: "closeBrace", ...base(pos + 1) });
			continue;
		}

		const two = rest.slice(0, 2);
		if (two === "<=" || two === ">=" || two === "<>") {
			emit({ kind: "operator", op: two, ...base(pos + 2) });
			continue;
		}
		const single = singleOperator(ch);
		if (single !== null) {
			emit({ kind: "operator", op: single, ...base(pos + 1) });
			continue;
		}

		if (ch === "!") {
			bail(
				"Sheet names that look like a cell or number must be quoted — write 'Sheet'!",
				pos,
				1,
			);
		}
		bail(`Unexpected character "${ch}"`, pos, 1);
	}

	tokens.push({
		kind: "end",
		position: text.length,
		length: 0,
		hadSpaceBefore: hadSpace,
	});
	return tokens;
}

type ReferenceSeed =
	| {
			readonly kind: "cell";
			readonly column: number;
			readonly columnAbsolute: boolean;
			readonly row: number;
			readonly rowAbsolute: boolean;
	  }
	| {
			readonly kind: "columnSpan";
			readonly startColumn: number;
			readonly startAbsolute: boolean;
			readonly endColumn: number;
			readonly endAbsolute: boolean;
	  }
	| {
			readonly kind: "rowSpan";
			readonly startRow: number;
			readonly startAbsolute: boolean;
			readonly endRow: number;
			readonly endAbsolute: boolean;
	  };

/**
 * Try the three bounded reference shapes at `pos`: column span `A:A`, cell
 * `A1`, row span `$3:$7`. Returns null when nothing (in-bounds, on a clean
 * boundary) matches — the caller falls through to sheet/name handling.
 * A trailing `!` rejects the column span so 3-D prefixes (`AB:CD!A1`) win.
 */
function tryReferenceToken(
	text: string,
	pos: number,
	rest: string,
	isNameContinueAt: (at: number) => boolean,
): { readonly token: ReferenceSeed; readonly end: number } | null {
	const span = COLUMN_SPAN.exec(rest);
	if (span !== null) {
		const boundary = pos + span[0].length;
		if (
			!isNameContinueAt(boundary) &&
			text.charAt(boundary) !== "!" &&
			text.charAt(boundary) !== "$"
		) {
			const startColumn = columnNumberFromLetters(span[2] ?? "");
			const endColumn = columnNumberFromLetters(span[4] ?? "");
			if (startColumn !== null && endColumn !== null) {
				return {
					token: {
						kind: "columnSpan",
						startColumn,
						startAbsolute: span[1] === "$",
						endColumn,
						endAbsolute: span[3] === "$",
					},
					end: boundary,
				};
			}
		}
	}
	const cell = CELL.exec(rest);
	if (cell !== null) {
		const boundary = pos + cell[0].length;
		if (!isNameContinueAt(boundary) && text.charAt(boundary) !== "$") {
			const column = columnNumberFromLetters(cell[2] ?? "");
			const row = Number.parseInt(cell[4] ?? "", 10);
			if (column !== null && row <= MAX_ROW) {
				return {
					token: {
						kind: "cell",
						column,
						columnAbsolute: cell[1] === "$",
						row,
						rowAbsolute: cell[3] === "$",
					},
					end: boundary,
				};
			}
		}
	}
	const rows = ROW_SPAN.exec(rest);
	if (rows !== null) {
		const boundary = pos + rows[0].length;
		if (!isNameContinueAt(boundary) && text.charAt(boundary) !== "$") {
			const startRow = Number.parseInt(rows[2] ?? "", 10);
			const endRow = Number.parseInt(rows[4] ?? "", 10);
			if (startRow <= MAX_ROW && endRow <= MAX_ROW) {
				return {
					token: {
						kind: "rowSpan",
						startRow,
						startAbsolute: rows[1] === "$",
						endRow,
						endAbsolute: rows[3] === "$",
					},
					end: boundary,
				};
			}
		}
	}
	return null;
}

function scanString(text: string, start: number): { readonly value: string; readonly end: number } {
	let p = start + 1;
	let value = "";
	while (p < text.length) {
		const ch = text.charAt(p);
		if (ch === '"') {
			if (text.charAt(p + 1) === '"') {
				value += '"';
				p += 2;
				continue;
			}
			return { value, end: p + 1 };
		}
		value += ch;
		p += 1;
	}
	bail('This text never closes — add a closing "', start, text.length - start);
}

function scanQuotedSheet(
	text: string,
	start: number,
): {
	readonly workbook: string | null;
	readonly first: string;
	readonly last: string | null;
	readonly end: number;
} {
	let p = start + 1;
	let content = "";
	let closed = false;
	while (p < text.length) {
		const ch = text.charAt(p);
		if (ch === "'") {
			if (text.charAt(p + 1) === "'") {
				content += "'";
				p += 2;
				continue;
			}
			p += 1;
			closed = true;
			break;
		}
		content += ch;
		p += 1;
	}
	if (!closed) {
		bail("This sheet name never closes — add a closing '", start, text.length - start);
	}
	if (text.charAt(p) !== "!") {
		bail("Expected ! after the quoted sheet name", start, p - start);
	}
	const end = p + 1;
	let workbook: string | null = null;
	let names = content;
	const wb = WORKBOOK_PREFIX.exec(names);
	if (wb !== null) {
		workbook = wb[1] ?? "";
		names = names.slice(wb[0].length);
	}
	// Sheet names can never contain `:` (illegal even quoted), so splitting
	// is safe; two parts make a 3-D reference: 'Jan:My Dec'!A1.
	const parts = names.split(":");
	if (parts.length > 2) {
		bail("A sheet range has one : — write 'First:Last'!", start, end - start);
	}
	const first = parts[0] ?? "";
	const last = parts.length === 2 ? (parts[1] ?? "") : null;
	if (first.length === 0 || last?.length === 0) {
		bail("Sheet name is empty", start, end - start);
	}
	return { workbook, first, last, end };
}

/**
 * Try to read `Sheet!`, `First:Last!` (3-D) starting at `from`; returns
 * null when no `!` terminates the shape — the caller treats the run as an
 * ordinary identifier.
 */
function tryFinishSheet(
	text: string,
	from: number,
	workbook: string | null,
): {
	readonly workbook: string | null;
	readonly first: string;
	readonly last: string | null;
	readonly end: number;
} | null {
	const firstMatch = NAME_RUN.exec(text.slice(from));
	if (firstMatch === null) {
		return null;
	}
	const first = firstMatch[0];
	let cursor = from + first.length;
	let last: string | null = null;
	if (text.charAt(cursor) === ":") {
		const secondMatch = NAME_RUN.exec(text.slice(cursor + 1));
		if (secondMatch !== null && text.charAt(cursor + 1 + secondMatch[0].length) === "!") {
			last = secondMatch[0];
			cursor = cursor + 1 + secondMatch[0].length;
		}
	}
	if (text.charAt(cursor) !== "!") {
		return null;
	}
	return { workbook, first, last, end: cursor + 1 };
}

/**
 * Scan a balanced-bracket structured-reference interior starting at `[`;
 * `'` escapes the next character (XLParser's column-specifier escape).
 */
function scanStructured(
	text: string,
	bracketPos: number,
): { readonly inner: string; readonly innerPosition: number; readonly end: number } {
	let p = bracketPos + 1;
	let depth = 1;
	while (p < text.length) {
		const ch = text.charAt(p);
		if (ch === "'") {
			p += 2;
			continue;
		}
		if (ch === "[") {
			depth += 1;
		} else if (ch === "]") {
			depth -= 1;
			if (depth === 0) {
				return {
					inner: text.slice(bracketPos + 1, p),
					innerPosition: bracketPos + 1,
					end: p + 1,
				};
			}
		}
		p += 1;
	}
	bail("This table reference never closes — add ]", bracketPos, text.length - bracketPos);
}
