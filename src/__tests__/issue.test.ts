/**
 * Pins the bail-out contract: positioned issues, length clamped to ≥ 1,
 * `tryRun` as the one sanctioned catch — real bugs still throw.
 */

import { describe, expect, it } from "vitest";
import { bail, tryRun } from "../issue";

describe("bail + tryRun", () => {
	it("converts a bail into a positioned issue", () => {
		const result = tryRun(() => bail("nope", 4, 2));
		expect(result).toEqual({
			ok: false,
			issue: { message: "nope", position: 4, length: 2 },
		});
	});

	it("clamps the underline to at least one character", () => {
		const result = tryRun(() => bail("nope", 7, 0));
		if (result.ok) {
			throw new Error("expected a refusal");
		}
		expect(result.issue.length).toBe(1);
	});

	it("passes values through on the happy path", () => {
		expect(tryRun(() => 42)).toEqual({ ok: true, value: 42 });
	});

	it("lets real bugs escape — only Bail is caught", () => {
		expect(() =>
			tryRun(() => {
				throw new Error("boom");
			}),
		).toThrow("boom");
	});
});
