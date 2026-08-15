/**
 * Pins the grid bounds and the bijective column code — the fence that
 * decides cell-vs-name for the whole lexer.
 */

import { describe, expect, it } from "vitest";
import { columnLettersFromNumber, columnNumberFromLetters, MAX_COLUMN } from "../a1";

describe("columnNumberFromLetters", () => {
	it("maps the bijective base-26 landmarks", () => {
		expect(columnNumberFromLetters("A")).toBe(1);
		expect(columnNumberFromLetters("Z")).toBe(26);
		expect(columnNumberFromLetters("AA")).toBe(27);
		expect(columnNumberFromLetters("AZ")).toBe(52);
		expect(columnNumberFromLetters("ZZ")).toBe(702);
		expect(columnNumberFromLetters("AAA")).toBe(703);
		expect(columnNumberFromLetters("XFD")).toBe(MAX_COLUMN);
	});

	it("is case-insensitive, like every Excel token", () => {
		expect(columnNumberFromLetters("xfd")).toBe(MAX_COLUMN);
		expect(columnNumberFromLetters("aa")).toBe(27);
	});

	it("returns null for anything that is not an existing column", () => {
		expect(columnNumberFromLetters("")).toBeNull();
		expect(columnNumberFromLetters("XFE")).toBeNull();
		expect(columnNumberFromLetters("AAAA")).toBeNull();
		expect(columnNumberFromLetters("A1")).toBeNull();
	});
});

describe("columnLettersFromNumber", () => {
	it("writes the canonical uppercase form", () => {
		expect(columnLettersFromNumber(1)).toBe("A");
		expect(columnLettersFromNumber(26)).toBe("Z");
		expect(columnLettersFromNumber(27)).toBe("AA");
		expect(columnLettersFromNumber(702)).toBe("ZZ");
		expect(columnLettersFromNumber(703)).toBe("AAA");
		expect(columnLettersFromNumber(MAX_COLUMN)).toBe("XFD");
	});

	it("round-trips with the reader across the whole shape space", () => {
		for (let column = 1; column <= 1000; column += 1) {
			expect(columnNumberFromLetters(columnLettersFromNumber(column))).toBe(column);
		}
		expect(columnNumberFromLetters(columnLettersFromNumber(MAX_COLUMN))).toBe(MAX_COLUMN);
	});
});
