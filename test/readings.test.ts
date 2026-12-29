import assert from "node:assert/strict";
import { it } from "node:test";
import { claudeWindows, codexWindows, percent, radiusWindows } from "../readings.ts";

const now = Date.parse("2026-03-10T00:00:00Z");
const seat = { principal_id: "mine", used: 0, allowance: 100 };
const bill = {
	ok: true,
	currency: "USD",
	membership: { status: "active", current_period_end: "2026-03-19T00:00:00Z" },
	capabilities: { manage: true },
	seats: [{ ...seat, principal_id: "other", used: 35 }, seat],
};
it("uses the signed-in seat's actual USD allowance and renewal, including real zero", () => {
	assert.deepEqual(radiusWindows(bill, "mine", now), [
		{ period: "month", used: 0, limit: 100, reset: Date.parse("2026-03-19T00:00:00Z") },
	]);
	assert.equal(percent(radiusWindows(bill, "other", now)[0]), 35);
});
it("never substitutes another seat, a zero denominator, an expired month or a missing measurement", () => {
	assert.deepEqual(radiusWindows(bill, "missing", now), []);
	assert.deepEqual(radiusWindows(bill, "mine", Date.parse("2026-03-20T00:00:00Z")), []);
	for (const change of [
		{ capabilities: { manage: false } },
		{ seats: [{ ...seat, allowance: 0 }] },
		{ seats: [{ ...seat, used: null }] },
		{ currency: "EUR" },
		{ membership: null },
	]) {
		assert.deepEqual(radiusWindows({ ...bill, ...change }, "mine", now), []);
	}
});
it("orders Codex windows by duration, not position, with absolute and relative resets", () => {
	const result = codexWindows(
		{
			rate_limit: {
				primary_window: { limit_window_seconds: 604800, used_percent: 80, reset_at: now / 1000 + 60 },
				secondary_window: { limit_window_seconds: 18000, used_percent: 0, reset_after_seconds: 12 },
			},
		},
		now,
	);
	assert.deepEqual(result, [
		{ period: "5h", used: 0, limit: 100, reset: now + 12000 },
		{ period: "week", used: 80, limit: 100, reset: now + 60000 },
	]);
});
it("ignores expired, unsupported and malformed readings; doesn't invent the second window", () => {
	const weekly = { limit_window_seconds: 604800, used_percent: 13 };
	assert.deepEqual(codexWindows({ rate_limit: { primary_window: weekly } }), [
		{ period: "week", used: 13, limit: 100, reset: null },
	]);
	for (const row of [
		null,
		{},
		{ ...weekly, used_percent: null },
		{ ...weekly, used_percent: -1 },
		{ ...weekly, reset_at: 1 },
		{ ...weekly, limit_window_seconds: 3600 },
	]) {
		assert.deepEqual(codexWindows({ rate_limit: { primary_window: row } }, now), []);
	}
});
it("reads Claude percentages without scaling or including model budgets", () => {
	const resets_at = "2026-03-10T03:00:00.000000+00:00";
	assert.deepEqual(
		claudeWindows(
			{
				five_hour: { utilization: 12.5, resets_at },
				seven_day: { utilization: 0, resets_at: null },
				seven_day_sonnet: { utilization: 90 },
			},
			now,
		),
		[
			{ period: "5h", used: 12.5, limit: 100, reset: Date.parse(resets_at) },
			{ period: "week", used: 0, limit: 100, reset: null },
		],
	);
});
it("omits missing, malformed and stale Claude readings", () => {
	for (const five_hour of [
		null,
		{},
		{ utilization: "12" },
		{ utilization: -1 },
		{ utilization: 101 },
		{ utilization: 3, resets_at: "invalid" },
		{ utilization: 3, resets_at: "2025-01-01T00:00:00Z" },
	])
		assert.deepEqual(claudeWindows({ five_hour }, now), []);
});
