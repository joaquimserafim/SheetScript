/**
 * The quirks corpus: pins the AST shapes where Excel disagrees with
 * ordinary languages — precedence oddities, reference operators, unions,
 * lambda invocation, arrays — plus positioned refusals.
 */

import { describe, expect, it } from "vitest";
import type { Expr } from "../ast";
import { parseFormula } from "../parse";

function astOf(text: string): Expr {
	const result = parseFormula(text);
	if (!result.ok) {
		throw new Error(`refused: ${result.issue.message} @ ${result.issue.position}`);
	}
	return result.ast;
}

function refusalOf(text: string) {
	const result = parseFormula(text);
	if (result.ok) {
		throw new Error("expected a refusal");
	}
	return result.issue;
}

function num(text: string): Expr {
	return { kind: "number", text };
}

function cell(column: number, row: number): Expr {
	return {
		kind: "cell",
		sheet: null,
		column,
		columnAbsolute: false,
		row,
		rowAbsolute: false,
	};
}

describe("precedence quirks", () => {
	it("binds unary minus tighter than ^ — Excel's -2^2 = 4", () => {
		expect(astOf("=-2^2")).toEqual({
			kind: "binary",
			op: "^",
			left: { kind: "unary", op: "-", operand: num("2") },
			right: num("2"),
		});
	});

	it("still reads 2^-2 as a negative exponent", () => {
		expect(astOf("=2^-2")).toEqual({
			kind: "binary",
			op: "^",
			left: num("2"),
			right: { kind: "unary", op: "-", operand: num("2") },
		});
	});

	it("keeps ^ left-associative — 2^3^2 = (2^3)^2", () => {
		expect(astOf("=2^3^2")).toEqual({
			kind: "binary",
			op: "^",
			left: { kind: "binary", op: "^", left: num("2"), right: num("3") },
			right: num("2"),
		});
	});

	it("binds postfix % tighter than ^ — 2^50% is 2^(50%)", () => {
		expect(astOf("=2^50%")).toEqual({
			kind: "binary",
			op: "^",
			left: num("2"),
			right: { kind: "postfix", op: "%", operand: num("50") },
		});
	});

	it("chains postfix % and stacks it over negation", () => {
		expect(astOf("=50%%")).toEqual({
			kind: "postfix",
			op: "%",
			operand: { kind: "postfix", op: "%", operand: num("50") },
		});
		expect(astOf("=-A1%")).toEqual({
			kind: "postfix",
			op: "%",
			operand: { kind: "unary", op: "-", operand: cell(1, 1) },
		});
	});

	it("chains comparisons left-associatively — 1<2<3 is (1<2)<3", () => {
		expect(astOf("=1<2<3")).toEqual({
			kind: "binary",
			op: "<",
			left: { kind: "binary", op: "<", left: num("1"), right: num("2") },
			right: num("3"),
		});
	});

	it("keeps arithmetic precedence ordinary where Excel is ordinary", () => {
		expect(astOf("=1+2*3")).toEqual({
			kind: "binary",
			op: "+",
			left: num("1"),
			right: { kind: "binary", op: "*", left: num("2"), right: num("3") },
		});
	});
});

describe("reference operators", () => {
	it("synthesizes intersection from the space between references", () => {
		expect(astOf("=SUM(A1:B2 B1:C3)")).toEqual({
			kind: "call",
			name: "SUM",
			args: [
				{
					kind: "intersect",
					left: { kind: "range", left: cell(1, 1), right: cell(2, 2) },
					right: { kind: "range", left: cell(2, 1), right: cell(3, 3) },
				},
			],
		});
	});

	it("binds reference operators above arithmetic — A1 B1+C1", () => {
		expect(astOf("=A1 B1+C1")).toEqual({
			kind: "binary",
			op: "+",
			left: { kind: "intersect", left: cell(1, 1), right: cell(2, 1) },
			right: cell(3, 1),
		});
	});

	it("reads union commas only inside a plain paren group", () => {
		expect(astOf("=SMALL((A1,A2),1)")).toEqual({
			kind: "call",
			name: "SMALL",
			args: [{ kind: "union", left: cell(1, 1), right: cell(1, 2) }, num("1")],
		});
	});

	it("teaches the paren rule for a bare top-level union", () => {
		const issue = refusalOf("=A1,B1");
		expect(issue.message).toBe("A union needs its own parentheses — write (A1,B1)");
		expect(issue.position).toBe(3);
	});

	it("lets #REF! sit inside reference positions", () => {
		expect(astOf("=Sheet1!#REF!")).toEqual({
			kind: "refError",
			sheet: { workbook: null, first: "Sheet1", last: null },
		});
		expect(astOf("=SUM(A1:#REF!)")).toEqual({
			kind: "call",
			name: "SUM",
			args: [
				{
					kind: "range",
					left: cell(1, 1),
					right: { kind: "refError", sheet: null },
				},
			],
		});
	});

	it("attaches sheet prefixes to the first endpoint only", () => {
		expect(astOf("='My Sheet'!A1:B2")).toEqual({
			kind: "range",
			left: {
				...cell(1, 1),
				sheet: { workbook: null, first: "My Sheet", last: null },
			},
			right: cell(2, 2),
		});
	});
});

describe("calls and arguments", () => {
	it("keeps empty arguments as nulls", () => {
		const argsOf = (text: string) => {
			const ast = astOf(text);
			if (ast.kind !== "call") {
				throw new Error("expected a call");
			}
			return ast.args;
		};
		expect(argsOf("=SUM(1,,2)")).toEqual([num("1"), null, num("2")]);
		expect(argsOf("=SUM()")).toEqual([]);
		expect(argsOf("=SUM(1,)")).toEqual([num("1"), null]);
		expect(argsOf("=SUM(,1)")).toEqual([null, num("1")]);
	});

	it("distinguishes TRUE the literal from TRUE() the call", () => {
		expect(astOf("=TRUE")).toEqual({ kind: "boolean", value: true });
		expect(astOf("=TRUE()")).toEqual({ kind: "call", name: "TRUE", args: [] });
	});

	it("parses lambda invocation — a call called again", () => {
		expect(astOf("=LAMBDA(x,x+1)(5)")).toEqual({
			kind: "invoke",
			callee: {
				kind: "call",
				name: "LAMBDA",
				args: [
					{ kind: "name", sheet: null, name: "x" },
					{
						kind: "binary",
						op: "+",
						left: { kind: "name", sheet: null, name: "x" },
						right: num("1"),
					},
				],
			},
			args: [num("5")],
		});
	});

	it("parses LET's bare-name arguments as names", () => {
		expect(astOf("=LET(a,1,a+1)")).toEqual({
			kind: "call",
			name: "LET",
			args: [
				{ kind: "name", sheet: null, name: "a" },
				num("1"),
				{
					kind: "binary",
					op: "+",
					left: { kind: "name", sheet: null, name: "a" },
					right: num("1"),
				},
			],
		});
	});
});

describe("modern operators", () => {
	it("parses @ as a prefix over the whole reference", () => {
		expect(astOf("=@A1:A10")).toEqual({
			kind: "unary",
			op: "@",
			operand: { kind: "range", left: cell(1, 1), right: cell(1, 10) },
		});
	});

	it("parses the spilled-range postfix", () => {
		expect(astOf("=SUM(A2#)")).toEqual({
			kind: "call",
			name: "SUM",
			args: [{ kind: "postfix", op: "#", operand: cell(1, 2) }],
		});
	});
});

describe("structured references", () => {
	it("parses table forms into typed items", () => {
		expect(astOf("=Table1[Col]")).toEqual({
			kind: "structured",
			table: "Table1",
			items: [{ kind: "column", name: "Col" }],
		});
		expect(astOf("=[@Col]")).toEqual({
			kind: "structured",
			table: null,
			items: [
				{ kind: "keyword", keyword: "#This Row" },
				{ kind: "column", name: "Col" },
			],
		});
		expect(astOf("=DeptSales[[#Headers],[SalesAmount]]")).toEqual({
			kind: "structured",
			table: "DeptSales",
			items: [
				{ kind: "keyword", keyword: "#Headers" },
				{ kind: "column", name: "SalesAmount" },
			],
		});
	});
});

describe("array constants", () => {
	it("reads rows and columns with signed numeric elements", () => {
		expect(astOf("={1,2;3,4}")).toEqual({
			kind: "array",
			rows: [
				[num("1"), num("2")],
				[num("3"), num("4")],
			],
		});
		expect(astOf('={-1,"a";TRUE,#N/A}')).toEqual({
			kind: "array",
			rows: [
				[
					{ kind: "unary", op: "-", operand: num("1") },
					{ kind: "string", value: "a" },
				],
				[
					{ kind: "boolean", value: true },
					{ kind: "error", code: "#N/A" },
				],
			],
		});
	});

	it("refuses non-constants with a teaching message", () => {
		expect(refusalOf("={A1}").message).toContain("Array constants hold only");
	});
});

describe("names vs cells at the fence", () => {
	it("reads one-past-the-grid as a name", () => {
		expect(astOf("=XFE1")).toEqual({ kind: "name", sheet: null, name: "XFE1" });
	});
});

describe("refusal positions", () => {
	it("points at the end for a dangling operator", () => {
		const issue = refusalOf("=1+");
		expect(issue.message).toContain("Expected a value");
		expect(issue.position).toBe(3);
	});

	it("points at the end for an unclosed call", () => {
		expect(refusalOf("=SUM(1").message).toContain("Expected , or )");
	});

	it("refuses the empty formula", () => {
		expect(refusalOf("").message).toContain("Expected a value");
		expect(refusalOf("=").message).toContain("Expected a value");
	});
});
