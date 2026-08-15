/**
 * Excel's operator precedence as one binding-power table — the single copy
 * both the parser and the serializer's minimal-parens logic read.
 *
 * Higher binds tighter; every infix operator is LEFT-associative. The table
 * deliberately encodes Excel's quirks, verified against Microsoft's
 * published precedence and XLParser's registered priorities:
 *
 * - unary minus sits ABOVE `^`, so `-2^2` is `(-2)^2` = 4;
 * - `^` is left-associative, so `2^3^2` is `(2^3)^2` = 64 (most languages
 *   disagree; Excel does not care);
 * - `%` and `#` are postfix and bind tighter than `^` (`2^50%` is
 *   `2^(50%)`);
 * - the three reference operators — range `:`, intersection (space), union
 *   `,` — sit above every value operator, in that order.
 */

export const INVOKE_BP = 95;
export const RANGE_BP = 90;
export const INTERSECT_BP = 85;
export const UNION_BP = 80;
export const PREFIX_BP = 70;
export const POSTFIX_BP = 65;

export type BinaryOp = "^" | "*" | "/" | "+" | "-" | "&" | "=" | "<>" | "<" | "<=" | ">" | ">=";

export const INFIX_BP: Readonly<Record<BinaryOp, number>> = {
	"^": 60,
	"*": 50,
	"/": 50,
	"+": 40,
	"-": 40,
	"&": 30,
	"=": 20,
	"<>": 20,
	"<": 20,
	"<=": 20,
	">": 20,
	">=": 20,
};

/** Narrow an operator lexeme to a binary operator, or null when it isn't one. */
export function binaryOpOf(op: string): BinaryOp | null {
	return op in INFIX_BP ? (op as BinaryOp) : null;
}
