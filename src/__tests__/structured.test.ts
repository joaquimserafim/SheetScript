/**
 * Pins the structured-reference interior sub-grammar: item forms, the @
 * shorthand, escapes, canonical keywords, and positioned refusals mapped
 * through basePosition.
 */

import { describe, expect, it } from "vitest";
import { tryRun } from "../issue";
import { escapeColumnName, parseStructuredSpec } from "../structured";

function specOf(inner: string) {
	return parseStructuredSpec(inner, 0);
}

function refusalOf(inner: string, basePosition = 0) {
	const result = tryRun(() => parseStructuredSpec(inner, basePosition));
	if (result.ok) {
		throw new Error("expected a refusal");
	}
	return result.issue;
}

describe("item forms", () => {
	it("reads the empty interior as the whole table", () => {
		expect(specOf("")).toEqual([]);
	});

	it("reads a bare column verbatim — spaces are part of the name", () => {
		expect(specOf("Col")).toEqual([{ kind: "column", name: "Col" }]);
		expect(specOf(" Col ")).toEqual([{ kind: "column", name: " Col " }]);
	});

	it("canonicalizes keywords case-insensitively", () => {
		expect(specOf("#Headers")).toEqual([{ kind: "keyword", keyword: "#Headers" }]);
		expect(specOf("#headers")).toEqual([{ kind: "keyword", keyword: "#Headers" }]);
		expect(specOf("#this row")).toEqual([{ kind: "keyword", keyword: "#This Row" }]);
	});

	it("reads a single bracketed keyword the same as the flat form", () => {
		expect(specOf("[#ALL]")).toEqual(specOf("#All"));
	});
});

describe("the @ shorthand", () => {
	it("expands @ to the #This Row keyword", () => {
		expect(specOf("@")).toEqual([{ kind: "keyword", keyword: "#This Row" }]);
		expect(specOf("@Col")).toEqual([
			{ kind: "keyword", keyword: "#This Row" },
			{ kind: "column", name: "Col" },
		]);
		expect(specOf("@[A]:[B]")).toEqual([
			{ kind: "keyword", keyword: "#This Row" },
			{ kind: "columnRange", from: "A", to: "B" },
		]);
	});
});

describe("item lists", () => {
	it("reads keyword + column lists", () => {
		expect(specOf("[#Headers],[Sales]")).toEqual([
			{ kind: "keyword", keyword: "#Headers" },
			{ kind: "column", name: "Sales" },
		]);
	});

	it("joins two columns with : into a range", () => {
		expect(specOf("[A]:[B]")).toEqual([{ kind: "columnRange", from: "A", to: "B" }]);
		expect(specOf("[#Headers],[A]:[B],[C]")).toEqual([
			{ kind: "keyword", keyword: "#Headers" },
			{ kind: "columnRange", from: "A", to: "B" },
			{ kind: "column", name: "C" },
		]);
	});

	it("ignores whitespace around the punctuation, not inside names", () => {
		expect(specOf(" [A] , [B] ")).toEqual([
			{ kind: "column", name: "A" },
			{ kind: "column", name: "B" },
		]);
		expect(specOf("[ A ]")).toEqual([{ kind: "column", name: " A " }]);
	});
});

describe("escapes", () => {
	it("unescapes the five specials behind '", () => {
		expect(specOf("'#OfItems")).toEqual([{ kind: "column", name: "#OfItems" }]);
		expect(specOf("Total '[x']")).toEqual([{ kind: "column", name: "Total [x]" }]);
	});

	it("escapes on the way back out", () => {
		expect(escapeColumnName("#Of[x]")).toBe("'#Of'[x']");
		expect(escapeColumnName("plain")).toBe("plain");
	});
});

describe("refusals, positioned through basePosition", () => {
	it("refuses unknown item specifiers", () => {
		expect(refusalOf("#Bogus").message).toContain("Unknown item specifier");
	});

	it("teaches the escape for unescaped specials", () => {
		const issue = refusalOf("A#B", 10);
		expect(issue.message).toContain("Escape");
		expect(issue.position).toBe(11);
	});

	it("refuses ranges over item specifiers", () => {
		expect(refusalOf("[A]:[#Data]").message).toContain("column range");
	});

	it("refuses an unterminated item and trailing junk", () => {
		expect(refusalOf("[A").message).toContain("never closes");
		expect(refusalOf("[A]x").message).toContain("Expected , or :");
	});

	it("refuses an empty column name in a list item", () => {
		expect(refusalOf("[]").message).toContain("empty");
	});

	it("reads '' as the escaped-quote column, not as empty", () => {
		expect(specOf("''")).toEqual([{ kind: "column", name: "'" }]);
	});
});
