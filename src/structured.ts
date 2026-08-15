/**
 * The structured-reference interior sub-grammar — everything between a
 * table reference's outer brackets.
 *
 * The lexer hands over the balanced inner text whole (`Table1[[#Headers],
 * [Sales]]` → inner `[#Headers],[Sales]`); this module parses it into typed
 * items. Forms, per Microsoft's structured-reference rules and XLParser's
 * column-specifier regex:
 *
 * - ``            → the whole table's data rows (`Table1[]`)
 * - `Col`         → one column (verbatim: spaces inside a name are
 *                   significant, `'` escapes any of `[ ] # @ '`)
 * - `#Headers`    → one item specifier (five exist; case-insensitive in,
 *                   canonical out)
 * - `@…`          → `#This Row` shorthand: `@`, `@Col`, `@[A]:[B]`
 * - `[…],[…]:[…]` → a bracketed item list; `:` joins two column items into
 *                   a column range; whitespace around the punctuation is
 *                   insignificant, whitespace inside a name is not
 *
 * Issues are positioned in the ORIGINAL formula text via `basePosition`.
 */

import type { StructuredItem, StructuredKeyword } from "./ast";
import { bail } from "./issue";

const KEYWORD_BY_LOWER: ReadonlyMap<string, StructuredKeyword> = new Map([
	["#all", "#All"],
	["#data", "#Data"],
	["#headers", "#Headers"],
	["#totals", "#Totals"],
	["#this row", "#This Row"],
]);

const ESCAPABLE = new Set(["[", "]", "#", "@", "'"]);

/** Escape a column name for serialization: `'` before any of `[ ] # @ '`. */
export function escapeColumnName(name: string): string {
	return name.replace(/(['[\]#@])/g, "'$1");
}

/**
 * Unescape a raw column specifier; refuses unescaped specials with a
 * teaching message. `absPosition` is where `raw` starts in the original
 * formula text.
 */
function unescapeColumnName(raw: string, absPosition: number): string {
	let name = "";
	let p = 0;
	while (p < raw.length) {
		const ch = raw.charAt(p);
		if (ch === "'") {
			const escaped = raw.charAt(p + 1);
			if (escaped === "") {
				bail("A ' at the end of a column name escapes nothing", absPosition + p, 1);
			}
			name += escaped;
			p += 2;
			continue;
		}
		if (ESCAPABLE.has(ch)) {
			bail(`Escape "${ch}" with ' inside a column name — write '${ch}`, absPosition + p, 1);
		}
		name += ch;
		p += 1;
	}
	if (name.length === 0) {
		bail("Column name is empty", absPosition, Math.max(1, raw.length));
	}
	return name;
}

function keywordOf(text: string, absPosition: number): StructuredKeyword {
	const keyword = KEYWORD_BY_LOWER.get(text.trim().toLowerCase());
	if (keyword === undefined) {
		bail(
			`Unknown item specifier "${text.trim()}" — one of #All, #Data, #Headers, #Totals, #This Row`,
			absPosition,
			Math.max(1, text.length),
		);
	}
	return keyword;
}

/**
 * Parse the inner text of a structured reference into items. Empty inner →
 * no items (the whole table). Bails with positions mapped through
 * `basePosition`.
 */
export function parseStructuredSpec(
	inner: string,
	basePosition: number,
): readonly StructuredItem[] {
	let p = 0;
	while (inner.charAt(p) === " ") {
		p += 1;
	}
	if (p >= inner.length) {
		return [];
	}
	const first = inner.charAt(p);
	if (first === "@") {
		const thisRow: StructuredItem = { kind: "keyword", keyword: "#This Row" };
		p += 1;
		if (p >= inner.length) {
			return [thisRow];
		}
		if (inner.charAt(p) === "[") {
			return [thisRow, ...parseItemList(inner, p, basePosition)];
		}
		return [
			thisRow,
			{
				kind: "column",
				name: unescapeColumnName(inner.slice(p), basePosition + p),
			},
		];
	}
	if (first === "#") {
		return [{ kind: "keyword", keyword: keywordOf(inner.slice(p), basePosition + p) }];
	}
	if (first === "[") {
		return parseItemList(inner, p, basePosition);
	}
	// A bare column specifier: the WHOLE inner text, verbatim — leading and
	// trailing spaces are part of the name here, matching XLParser.
	return [{ kind: "column", name: unescapeColumnName(inner, basePosition) }];
}

/** Parse `[item],[item]:[item],…` starting at an opening `[`. */
function parseItemList(inner: string, startAt: number, basePosition: number): StructuredItem[] {
	const items: StructuredItem[] = [];
	let p = startAt;

	const skipSpaces = (): void => {
		while (inner.charAt(p) === " ") {
			p += 1;
		}
	};

	const parseBracketedItem = (): StructuredItem => {
		if (inner.charAt(p) !== "[") {
			bail("Expected [ to open an item", basePosition + p, 1);
		}
		p += 1;
		const start = p;
		let raw = "";
		while (p < inner.length) {
			const ch = inner.charAt(p);
			if (ch === "'") {
				raw += ch + inner.charAt(p + 1);
				p += 2;
				continue;
			}
			if (ch === "]") {
				p += 1;
				if (raw.startsWith("#")) {
					return { kind: "keyword", keyword: keywordOf(raw, basePosition + start) };
				}
				return {
					kind: "column",
					name: unescapeColumnName(raw, basePosition + start),
				};
			}
			raw += ch;
			p += 1;
		}
		bail("This item never closes — add ]", basePosition + start - 1, 1);
	};

	for (;;) {
		skipSpaces();
		items.push(parseBracketedItem());
		skipSpaces();
		if (p >= inner.length) {
			return items;
		}
		const ch = inner.charAt(p);
		if (ch === ",") {
			p += 1;
			continue;
		}
		if (ch === ":") {
			const colonAt = p;
			p += 1;
			skipSpaces();
			const to = parseBracketedItem();
			const from = items.pop();
			if (from === undefined || from.kind !== "column" || to.kind !== "column") {
				bail(
					"A column range joins two [column] items — item specifiers cannot span",
					basePosition + colonAt,
					1,
				);
			}
			items.push({ kind: "columnRange", from: from.name, to: to.name });
			skipSpaces();
			if (p >= inner.length) {
				return items;
			}
			if (inner.charAt(p) === ",") {
				p += 1;
				continue;
			}
			bail("Expected , after the column range", basePosition + p, 1);
		}
		bail("Expected , or : between items", basePosition + p, 1);
	}
}
