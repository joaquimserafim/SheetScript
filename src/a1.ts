/**
 * The A1 grid's real bounds and the bijective column code.
 *
 * The bounds are lexer-load-bearing, not trivia: `AAA1` is a cell because
 * AAA ≤ XFD, while `XFE1` is a NAME because XFE is one past the last column.
 * Excel classifies by the same fence (the XLParser grammar encodes exactly
 * these limits as bounded regexes), so getting it wrong mis-tokenizes real
 * formulas.
 */

/** Columns run A..XFD. */
export const MAX_COLUMN = 16_384;

/** Rows run 1..1_048_576. */
export const MAX_ROW = 1_048_576;

/**
 * Column letters → 1-based column number, or null when the text is not a
 * column that exists (empty, non-letters, past XFD). Case-insensitive, like
 * every Excel token.
 */
export function columnNumberFromLetters(letters: string): number | null {
	if (letters.length === 0) {
		return null;
	}
	let column = 0;
	for (const ch of letters.toUpperCase()) {
		const code = ch.charCodeAt(0);
		if (code < 65 || code > 90) {
			return null;
		}
		column = column * 26 + (code - 64);
		if (column > MAX_COLUMN) {
			return null;
		}
	}
	return column;
}

/**
 * 1-based column number → canonical uppercase letters (bijective base-26:
 * there is no zero digit, which is why the `- 1` sits inside the loop).
 * Callers pass numbers the parser already bounded; out-of-range input would
 * produce longer letter runs, never a wrong in-range answer.
 */
export function columnLettersFromNumber(column: number): string {
	let rest = column;
	let letters = "";
	while (rest > 0) {
		const digit = (rest - 1) % 26;
		letters = String.fromCharCode(65 + digit) + letters;
		rest = Math.trunc((rest - 1) / 26);
	}
	return letters;
}
