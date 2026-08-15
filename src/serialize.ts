/**
 * Canonical serialization: AST → formula text, with the round-trip property
 * `parseFormula(serializeFormula(ast))` returning a structurally identical
 * tree (pinned in tests).
 *
 * Parentheses are re-derived, minimal, from the same binding-power table
 * the parser reads: wrap a child when it binds looser than its parent, or
 * equally on the right side (every operator is left-associative). Unions
 * always print inside their own parens — that is the only legal spelling —
 * and a union spine flattens to `(A,B,C)`.
 */

import { columnLettersFromNumber } from "./a1";
import type { ArrayElement, Expr, SheetPrefix, StructuredItem } from "./ast";
import { INFIX_BP, INTERSECT_BP, POSTFIX_BP, PREFIX_BP, RANGE_BP, UNION_BP } from "./precedence";
import { escapeColumnName } from "./structured";

export function serializeFormula(ast: Expr): string {
	return `=${serializeExpr(ast)}`;
}

function bpOf(e: Expr): number {
	switch (e.kind) {
		case "binary":
			return INFIX_BP[e.op];
		case "unary":
			return PREFIX_BP;
		case "postfix":
			return POSTFIX_BP;
		case "range":
			return RANGE_BP;
		case "intersect":
			return INTERSECT_BP;
		default:
			// Literals, references, calls, arrays — and unions, which print
			// self-parenthesized and therefore bind like an atom.
			return 100;
	}
}

function wrapped(child: Expr, parentBp: number, isRightSide: boolean): string {
	const text = serializeExpr(child);
	const bp = bpOf(child);
	if (bp < parentBp || (bp === parentBp && isRightSide)) {
		return `(${text})`;
	}
	return text;
}

function serializeExpr(e: Expr): string {
	switch (e.kind) {
		case "number":
			return e.text;
		case "string":
			return `"${e.value.replace(/"/g, '""')}"`;
		case "boolean":
			return e.value ? "TRUE" : "FALSE";
		case "error":
			return e.code;
		case "refError":
			return `${sheetPrefixText(e.sheet)}#REF!`;
		case "cell":
			return `${sheetPrefixText(e.sheet)}${e.columnAbsolute ? "$" : ""}${columnLettersFromNumber(e.column)}${e.rowAbsolute ? "$" : ""}${e.row}`;
		case "columnSpan":
			return `${sheetPrefixText(e.sheet)}${e.startAbsolute ? "$" : ""}${columnLettersFromNumber(e.startColumn)}:${e.endAbsolute ? "$" : ""}${columnLettersFromNumber(e.endColumn)}`;
		case "rowSpan":
			return `${sheetPrefixText(e.sheet)}${e.startAbsolute ? "$" : ""}${e.startRow}:${e.endAbsolute ? "$" : ""}${e.endRow}`;
		case "name":
			return `${sheetPrefixText(e.sheet)}${e.name}`;
		case "structured":
			return serializeStructured(e.table, e.items);
		case "array":
			return `{${e.rows.map(serializeArrayRow).join(";")}}`;
		case "unary":
			return `${e.op}${wrapped(e.operand, PREFIX_BP, false)}`;
		case "postfix":
			return `${wrapped(e.operand, POSTFIX_BP, false)}${e.op}`;
		case "binary": {
			const bp = INFIX_BP[e.op];
			return `${wrapped(e.left, bp, false)}${e.op}${wrapped(e.right, bp, true)}`;
		}
		case "range":
			return `${wrapped(e.left, RANGE_BP, false)}:${wrapped(e.right, RANGE_BP, true)}`;
		case "intersect":
			return `${wrapped(e.left, INTERSECT_BP, false)} ${wrapped(e.right, INTERSECT_BP, true)}`;
		case "union": {
			const parts: Expr[] = [];
			let walk: Expr = e;
			while (walk.kind === "union") {
				parts.unshift(walk.right);
				walk = walk.left;
			}
			parts.unshift(walk);
			return `(${parts.map((part) => wrapped(part, UNION_BP, false)).join(",")})`;
		}
		case "call":
			return `${e.name}(${serializeArgs(e.args)})`;
		case "invoke":
			return `${serializeExpr(e.callee)}(${serializeArgs(e.args)})`;
	}
}

function serializeArgs(args: readonly (Expr | null)[]): string {
	return args.map((arg) => (arg === null ? "" : serializeExpr(arg))).join(",");
}

function serializeArrayRow(row: readonly ArrayElement[]): string {
	return row.map((element) => serializeExpr(element)).join(",");
}

const UNQUOTED_SHEET = /^[\p{L}_\\][\p{L}\p{N}_.\\?]*$/u;
const CELL_LIKE = /^\$?[A-Za-z]{1,3}\$?[1-9][0-9]{0,6}$/;
const UNQUOTED_WORKBOOK = /^[A-Za-z0-9._]+$/;

function sheetNameNeedsQuote(name: string): boolean {
	if (!UNQUOTED_SHEET.test(name)) {
		return true;
	}
	// A sheet that LOOKS like a cell, boolean, or R1C1 fragment must be
	// quoted or it would lex as that other thing. Over-quoting is always
	// safe, so the cell check skips the grid-bounds subtlety on purpose.
	if (CELL_LIKE.test(name)) {
		return true;
	}
	const upper = name.toUpperCase();
	return upper === "TRUE" || upper === "FALSE";
}

function sheetPrefixText(sheet: SheetPrefix | null): string {
	if (sheet === null) {
		return "";
	}
	const workbook = sheet.workbook === null ? "" : `[${sheet.workbook}]`;
	const names = sheet.last === null ? sheet.first : `${sheet.first}:${sheet.last}`;
	const needsQuote =
		sheetNameNeedsQuote(sheet.first) ||
		(sheet.last !== null && sheetNameNeedsQuote(sheet.last)) ||
		(sheet.workbook !== null && !UNQUOTED_WORKBOOK.test(sheet.workbook));
	if (needsQuote) {
		return `'${`${workbook}${names}`.replace(/'/g, "''")}'!`;
	}
	return `${workbook}${names}!`;
}

function itemText(item: StructuredItem): string {
	switch (item.kind) {
		case "keyword":
			return `[${item.keyword}]`;
		case "column":
			return `[${escapeColumnName(item.name)}]`;
		case "columnRange":
			return `[${escapeColumnName(item.from)}]:[${escapeColumnName(item.to)}]`;
	}
}

function serializeStructured(table: string | null, items: readonly StructuredItem[]): string {
	const head = table ?? "";
	const first = items[0];
	if (first === undefined) {
		return `${head}[]`;
	}
	if (items.length === 1) {
		// Single item: the flat form — Table1[Col], Table1[#Headers],
		// Table1[[A]:[B]] (a lone range still needs its outer brackets).
		if (first.kind === "keyword") {
			return `${head}[${first.keyword}]`;
		}
		if (first.kind === "column") {
			return `${head}[${escapeColumnName(first.name)}]`;
		}
		return `${head}[${itemText(first)}]`;
	}
	// The @ sugar: [#This Row] followed by one column or one range.
	if (first.kind === "keyword" && first.keyword === "#This Row" && items.length === 2) {
		const only = items[1];
		if (only !== undefined && only.kind === "column") {
			return `${head}[@${escapeColumnName(only.name)}]`;
		}
		if (only !== undefined && only.kind === "columnRange") {
			return `${head}[@${itemText(only)}]`;
		}
	}
	return `${head}[${items.map(itemText).join(",")}]`;
}
