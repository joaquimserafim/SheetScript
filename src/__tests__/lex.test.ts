/**
 * Pins the lexer's contextual decisions: cell-vs-name by grid bounds,
 * sheet prefixes as one token, span tokens, error literals, the
 * `hadSpaceBefore` flag, and exact issue positions.
 */

import { describe, expect, it } from "vitest";
import { lex } from "../lex";
import type { Token } from "../tokens";

function tokensOf(text: string): readonly Token[] {
	const result = lex(text);
	if (!result.ok) {
		throw new Error(`lex refused: ${result.issue.message}`);
	}
	return result.tokens;
}

function kindsOf(text: string): readonly string[] {
	return tokensOf(text).map((t) => t.kind);
}

function refusalOf(text: string) {
	const result = lex(text);
	if (result.ok) {
		throw new Error("expected a refusal");
	}
	return result.issue;
}

describe("numbers", () => {
	it("lexes every shape with the raw lexeme kept", () => {
		for (const raw of ["1", "1.5", ".5", "5.", "1.5E+10", "2e-3"]) {
			const [token] = tokensOf(raw);
			expect(token).toMatchObject({ kind: "number", text: raw });
		}
	});

	it("keeps numbers unsigned — the sign is an operator", () => {
		expect(kindsOf("-1")).toEqual(["operator", "number", "end"]);
	});
});

describe("strings", () => {
	it("unescapes the doubled quote", () => {
		const [token] = tokensOf('"He said ""hi"""');
		expect(token).toMatchObject({ kind: "string", value: 'He said "hi"' });
	});

	it("refuses an unterminated string at the opening quote", () => {
		const issue = refusalOf('"abc');
		expect(issue.position).toBe(0);
		expect(issue.message).toContain("never closes");
	});
});

describe("booleans and function heads", () => {
	it("classifies TRUE by the character after the run", () => {
		expect(tokensOf("TRUE")[0]).toMatchObject({ kind: "boolean", value: true });
		expect(tokensOf("false")[0]).toMatchObject({ kind: "boolean", value: false });
		expect(kindsOf("TRUE()")).toEqual(["func", "closeParen", "end"]);
	});

	it("lexes a name immediately followed by ( as a function head", () => {
		expect(tokensOf("SUM(")[0]).toMatchObject({ kind: "func", name: "SUM" });
		expect(tokensOf("_xlfn.XLOOKUP(")[0]).toMatchObject({
			kind: "func",
			name: "_xlfn.XLOOKUP",
		});
	});
});

describe("error literals", () => {
	it("matches the known set, canonicalized to uppercase", () => {
		expect(tokensOf("#DIV/0!")[0]).toMatchObject({ kind: "error", code: "#DIV/0!" });
		expect(tokensOf("#n/a")[0]).toMatchObject({ kind: "error", code: "#N/A" });
		expect(tokensOf("#GETTING_DATA")[0]).toMatchObject({
			kind: "error",
			code: "#GETTING_DATA",
		});
	});

	it("catches modern errors through the open-ended fallback", () => {
		expect(tokensOf("#SPILL!")[0]).toMatchObject({ kind: "error", code: "#SPILL!" });
		expect(tokensOf("#CALC!")[0]).toMatchObject({ kind: "error", code: "#CALC!" });
	});

	it("gives #REF! its own kind", () => {
		expect(kindsOf("#REF!")).toEqual(["refError", "end"]);
	});

	it("lexes a bare # as the spilled-range operator", () => {
		expect(kindsOf("A2#")).toEqual(["cell", "operator", "end"]);
	});
});

describe("cells and the grid fence", () => {
	it("reads per-axis $ anchors", () => {
		expect(tokensOf("$A$1")[0]).toMatchObject({
			kind: "cell",
			column: 1,
			columnAbsolute: true,
			row: 1,
			rowAbsolute: true,
		});
		expect(tokensOf("B$2")[0]).toMatchObject({
			kind: "cell",
			column: 2,
			columnAbsolute: false,
			row: 2,
			rowAbsolute: true,
		});
	});

	it("classifies by the real bounds: XFD1048576 is a cell, one past is a name", () => {
		expect(tokensOf("XFD1048576")[0]).toMatchObject({
			kind: "cell",
			column: 16_384,
			row: 1_048_576,
		});
		expect(tokensOf("XFE1")[0]).toMatchObject({ kind: "name", name: "XFE1" });
		expect(tokensOf("A1048577")[0]).toMatchObject({ kind: "name", name: "A1048577" });
	});

	it("treats leading-zero rows as names, like Excel's #NAME?", () => {
		expect(tokensOf("A01")[0]).toMatchObject({ kind: "name", name: "A01" });
	});

	it("keeps whole runs together: A1B is a name, not a cell plus junk", () => {
		expect(tokensOf("A1B")[0]).toMatchObject({ kind: "name", name: "A1B" });
	});
});

describe("span tokens", () => {
	it("lexes whole-column and whole-row spans as single tokens", () => {
		expect(tokensOf("A:A")[0]).toMatchObject({
			kind: "columnSpan",
			startColumn: 1,
			endColumn: 1,
		});
		expect(tokensOf("$B:$D")[0]).toMatchObject({
			kind: "columnSpan",
			startColumn: 2,
			startAbsolute: true,
			endColumn: 4,
			endAbsolute: true,
		});
		expect(tokensOf("1:1")[0]).toMatchObject({ kind: "rowSpan", startRow: 1, endRow: 1 });
	});

	it("keeps a bounded range as two cells around the : operator", () => {
		expect(kindsOf("A1:B2")).toEqual(["cell", "operator", "cell", "end"]);
	});
});

describe("sheet prefixes", () => {
	it("lexes the prefix and its ! as one token", () => {
		expect(tokensOf("Sheet1!A1")[0]).toMatchObject({
			kind: "sheet",
			workbook: null,
			first: "Sheet1",
			last: null,
		});
	});

	it("unquotes and unescapes quoted names", () => {
		expect(tokensOf("'My Sheet'!A1")[0]).toMatchObject({ kind: "sheet", first: "My Sheet" });
		expect(tokensOf("'It''s data'!B2")[0]).toMatchObject({
			kind: "sheet",
			first: "It's data",
		});
	});

	it("reads 3-D spans and workbook prefixes", () => {
		expect(tokensOf("Sheet1:Sheet3!A1")[0]).toMatchObject({
			kind: "sheet",
			first: "Sheet1",
			last: "Sheet3",
		});
		expect(tokensOf("[1]Sheet1!A1")[0]).toMatchObject({
			kind: "sheet",
			workbook: "1",
			first: "Sheet1",
		});
		expect(tokensOf("'[2]My Sheet'!A1")[0]).toMatchObject({
			kind: "sheet",
			workbook: "2",
			first: "My Sheet",
		});
	});

	it("teaches when a cell-like sheet name is unquoted", () => {
		const issue = refusalOf("A1!B2");
		expect(issue.message).toContain("must be quoted");
		expect(issue.position).toBe(2);
	});
});

describe("structured reference tokens", () => {
	it("captures the table and the raw balanced interior", () => {
		expect(tokensOf("Table1[Col]")[0]).toMatchObject({
			kind: "structured",
			table: "Table1",
			inner: "Col",
		});
		expect(tokensOf("[@Col]")[0]).toMatchObject({
			kind: "structured",
			table: null,
			inner: "@Col",
		});
		expect(tokensOf("Table1[[A]:[B]]")[0]).toMatchObject({
			kind: "structured",
			inner: "[A]:[B]",
		});
	});

	it("refuses an unterminated bracket", () => {
		expect(refusalOf("Tbl[Col").message).toContain("never closes");
	});
});

describe("whitespace and positions", () => {
	it("stamps hadSpaceBefore instead of emitting a token", () => {
		const tokens = tokensOf("A1 B1");
		expect(tokens.map((t) => t.kind)).toEqual(["cell", "cell", "end"]);
		expect(tokens[0]?.hadSpaceBefore).toBe(false);
		expect(tokens[1]?.hadSpaceBefore).toBe(true);
	});

	it("records exact positions and lengths", () => {
		const tokens = tokensOf("=A1+2");
		expect(tokens.map((t) => [t.kind, t.position, t.length])).toEqual([
			["operator", 0, 1],
			["cell", 1, 2],
			["operator", 3, 1],
			["number", 4, 1],
			["end", 5, 0],
		]);
	});

	it("lexes the empty formula to a lone end token", () => {
		expect(kindsOf("")).toEqual(["end"]);
	});
});

describe("refusals", () => {
	it("refuses characters outside the language", () => {
		const issue = refusalOf("1 ~ 2");
		expect(issue.message).toContain('"~"');
		expect(issue.position).toBe(2);
	});
});
