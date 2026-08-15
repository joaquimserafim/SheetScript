/**
 * Pins canonical serialization (minimal parens, quoting, sugar) and THE
 * property the library stands on: parse(serialize(ast)) is structurally
 * identical to ast, across the whole corpus.
 */

import { describe, expect, it } from "vitest";
import { parseFormula } from "../parse";
import { serializeFormula } from "../serialize";

function canonical(text: string): string {
	const result = parseFormula(text);
	if (!result.ok) {
		throw new Error(`refused: ${result.issue.message} @ ${result.issue.position}`);
	}
	return serializeFormula(result.ast);
}

describe("canonical text", () => {
	it("strips redundant whitespace and keeps needed parens", () => {
		expect(canonical("=1 + 2*3")).toBe("=1+2*3");
		expect(canonical("=(1+2)*3")).toBe("=(1+2)*3");
		expect(canonical("=SUM( A1 , B2 )")).toBe("=SUM(A1,B2)");
	});

	it("re-derives minimal parens from associativity", () => {
		expect(canonical("=(1-2)-3")).toBe("=1-2-3");
		expect(canonical("=1-(2-3)")).toBe("=1-(2-3)");
		expect(canonical("=2^(3^2)")).toBe("=2^(3^2)");
		expect(canonical("=(2^3)^2")).toBe("=2^3^2");
	});

	it("uppercases cells but preserves user casing of names and functions", () => {
		expect(canonical("=sum(a1)")).toBe("=sum(A1)");
	});

	it("quotes sheet names only when needed", () => {
		expect(canonical("='Sheet1'!A1")).toBe("=Sheet1!A1");
		expect(canonical("='A1'!B2")).toBe("='A1'!B2");
		expect(canonical("='My Sheet'!A1")).toBe("='My Sheet'!A1");
		expect(canonical("='It''s data'!B2")).toBe("='It''s data'!B2");
	});

	it("flattens single-item structured lists to the flat form", () => {
		expect(canonical("=Table1[[Col]]")).toBe("=Table1[Col]");
		expect(canonical("=Table1[[#ALL]]")).toBe("=Table1[#All]");
	});

	it("keeps the @ sugar", () => {
		expect(canonical("=[@Col]")).toBe("=[@Col]");
		expect(canonical("=Table1[@[A]:[B]]")).toBe("=Table1[@[A]:[B]]");
	});

	it("re-escapes strings and column names", () => {
		expect(canonical('="He said ""hi"""')).toBe('="He said ""hi"""');
		expect(canonical("=DeptSales['#OfItems]")).toBe("=DeptSales['#OfItems]");
	});

	it("prints unions self-parenthesized, flattened along the left spine", () => {
		expect(canonical("=SMALL((A1,A2,A3),1)")).toBe("=SMALL((A1,A2,A3),1)");
	});
});

describe("the round-trip property", () => {
	const corpus = [
		"=1",
		"=.5+5.",
		"=1.5E+10*2e-3",
		'="He said ""hi"""',
		"=TRUE",
		"=TRUE()",
		"=#N/A",
		"=#DIV/0!",
		"=#SPILL!",
		"=-2^2",
		"=2^-2",
		"=2^3^2",
		"=2^50%",
		"=50%%",
		"=-A1%",
		"=1<2<3",
		"=1<>2",
		'="a"&"b"&"c"',
		"=(1+2)*3",
		"=1-(2-3)",
		"=A1",
		"=$A$1+B$2+$C3",
		"=XFD1048576",
		"=XFE1",
		"=A:A",
		"=$B:$D",
		"=1:1",
		"=A1:B2",
		"=A1:INDEX(B1:B10,3)",
		"=SUM(A1:#REF!)",
		"=Sheet1!A1",
		"=Sheet1!MyName",
		"=Sheet1!#REF!",
		"='My Sheet'!A1:B2",
		"='It''s data'!B2",
		"=Sheet1:Sheet3!A1",
		"=[1]Sheet1!A1",
		"='[2]My Sheet'!A1",
		"=SUM(A1:B2 B1:C3)",
		"=A1 B1+C1",
		"=SMALL((A1,A2),1)",
		"=SMALL((A1,(A2,A3)),1)",
		"=SUM(1,,2)",
		"=SUM(1,)",
		"=SUM(,1)",
		"=SUM()",
		'=IF(A1>=0,"pos","neg")',
		"=LET(a,1,a+1)",
		"=LAMBDA(x,x+1)(5)",
		"=@A1:A10",
		"=@INDEX(A1:A10,B1)",
		"=SUM(A2#)",
		"=Table1[]",
		"=Table1[Col]",
		"=Table1[#Data]",
		"=[@Col]",
		"=[@]",
		"=Table1[@[A]:[B]]",
		"=DeptSales[[#Headers],[SalesAmount]]",
		"=DeptSales[[SalesPerson]:[Region]]",
		"=DeptSales['#OfItems]",
		"={1,2;3,4}",
		'={-1,"a";TRUE,#N/A}',
		"=_xlfn.XLOOKUP(A1,B:B,C:C)",
		"=INDEX(A1:B10,3):C5",
	];

	it.each(corpus)("parse(serialize(parse(%s))) is structurally identical", (formula) => {
		const first = parseFormula(formula);
		if (!first.ok) {
			throw new Error(`refused: ${first.issue.message} @ ${first.issue.position}`);
		}
		const text = serializeFormula(first.ast);
		const second = parseFormula(text);
		if (!second.ok) {
			throw new Error(
				`reparse refused ${JSON.stringify(text)}: ${second.issue.message} @ ${second.issue.position}`,
			);
		}
		expect(second.ast).toEqual(first.ast);
	});

	it("serializes into a fixed point — a second round trip changes nothing", () => {
		for (const formula of corpus) {
			const once = canonical(formula);
			expect(canonical(once)).toBe(once);
		}
	});
});
