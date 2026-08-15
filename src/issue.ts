/**
 * The bail-out shape every SheetScript stage shares.
 *
 * Two rules, applied everywhere:
 *
 * - Issues THROW internally (`Bail`) so a recursive descent can quit from
 *   any depth, and the single catch at each public entry (`tryRun`) turns
 *   them back into a Result. Callers never see a throw.
 * - Every issue points at a span of the ORIGINAL text — `position` +
 *   `length` — so an editor can underline the exact offending characters.
 *   First issue wins; there is no error recovery and no partial AST.
 */

export interface SheetScriptIssue {
	readonly message: string;
	/** Character offset into the original formula text. */
	readonly position: number;
	/** How many characters to underline (always ≥ 1). */
	readonly length: number;
}

/** The internal carrier — never escapes `tryRun`. */
export class Bail extends Error {
	constructor(readonly issue: SheetScriptIssue) {
		super(issue.message);
	}
}

/**
 * Refuse at `position`, underlining `length` chars. A function declaration
 * (not an arrow) on purpose: TypeScript only propagates a `never` return
 * through control flow for a declaration, so call sites narrow after it.
 */
export function bail(message: string, position: number, length: number): never {
	throw new Bail({ message, position, length: Math.max(1, length) });
}

export type RunResult<T> =
	| { readonly ok: true; readonly value: T }
	| { readonly ok: false; readonly issue: SheetScriptIssue };

/** The one sanctioned catch: run a stage, convert its Bail to a Result. */
export function tryRun<T>(run: () => T): RunResult<T> {
	try {
		return { ok: true, value: run() };
	} catch (error) {
		if (error instanceof Bail) {
			return { ok: false, issue: error.issue };
		}
		throw error;
	}
}
