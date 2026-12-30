import assert from "node:assert/strict";
import { it } from "node:test";
import {
	claudeWindows,
	codexWindows,
	grokWindows,
	openrouterWindows,
	percent,
	radiusWindows,
	subscriptionType,
} from "../readings.ts";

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
		{ utilization: 3, resets_at: "invalid" },
		{ utilization: 3, resets_at: "2025-01-01T00:00:00Z" },
	])
		assert.deepEqual(claudeWindows({ five_hour }, now), []);
});
it("recognizes the built-in xAI provider only", () => {
	assert.equal(subscriptionType("pi.providers.xai"), "xai");
	assert.equal(subscriptionType("custom.xai"), undefined);
});
it("reads the Grok subscription percentage and prioritizes the current period", () => {
	const end = "2026-03-20T00:00:00Z";
	const config = { creditUsagePercent: 32.5, currentPeriod: { end }, billingPeriodEnd: "2026-04-01T00:00:00Z" };
	assert.deepEqual(grokWindows({ config }, now), [
		{ period: "credits", used: 32.5, limit: 100, reset: Date.parse(end) },
	]);
	assert.deepEqual(grokWindows({ config: { creditUsagePercent: 0, billingPeriodEnd: end } }, now), [
		{ period: "credits", used: 0, limit: 100, reset: Date.parse(end) },
	]);
});
it("does not substitute paid balances or stale Grok data for subscription usage", () => {
	for (const config of [
		{ prepaidBalance: { val: 2500 }, onDemandCap: { val: 10 }, onDemandUsed: { val: 2 } },
		{ creditUsagePercent: -1 },
		{ creditUsagePercent: "10" },
		{ creditUsagePercent: 4, billingPeriodEnd: "invalid" },
		{ creditUsagePercent: 10, currentPeriod: { end: "2026-02-01T00:00:00Z" } },
	])
		assert.deepEqual(grokWindows({ config }, now), []);
});
const resets_at = "2026-03-16T00:00:00.000Z";
const budget = { limit_usd: 50, spend_usd: 32.5, remaining_usd: 17.5, reset_interval: "weekly", resets_at };
const credits = { data: { total_credits: 100.5, total_usage: 25.75 } };
it("prefers OpenRouter's blocking budget over the key's own limit and adds the balance", () => {
	const key = { data: { effective_budget: budget, limit: 100, limit_remaining: 74.5, usage_monthly: 25.5 } };
	assert.deepEqual(openrouterWindows(key, credits, now), [
		{ period: "budget", used: 32.5, limit: 50, reset: Date.parse(resets_at) },
		{ period: "balance", used: 25.75, limit: 100.5, reset: null },
	]);
	assert.equal(openrouterWindows(key, undefined, now).length, 1);
});
it("derives a resetting key limit from what remains, not all-time usage", () => {
	const key = { data: { effective_budget: null, limit: 100, limit_remaining: 74.5, usage: 900 } };
	assert.deepEqual(openrouterWindows(key, undefined, now), [
		{ period: "budget", used: 25.5, limit: 100, reset: null },
	]);
	const spent = openrouterWindows({ data: { limit: 0, limit_remaining: 0 } }, undefined, now);
	assert.equal(percent(spent[0]), 100);
});
it("falls back to OpenRouter spending only without a limit or balance, and never invents one", () => {
	const key = { data: { effective_budget: null, limit: null, limit_remaining: null, usage_monthly: 4.2 } };
	assert.deepEqual(openrouterWindows(key, credits, now), [
		{ period: "balance", used: 25.75, limit: 100.5, reset: null },
	]);
	assert.deepEqual(openrouterWindows(key, undefined, now), [{ period: "spent", used: 4.2, limit: 0, reset: null }]);
	assert.deepEqual(openrouterWindows(undefined, undefined, now), []);
	const stale = { data: { effective_budget: { ...budget, resets_at: "2026-02-01T00:00:00Z" } } };
	assert.deepEqual(openrouterWindows(stale, undefined, now), []);
});

it("shows a limit gone over as full instead of dropping it", () => {
	const [row] = claudeWindows({ five_hour: { utilization: 104, resets_at: null } }, now);
	assert.equal(percent(row), 100);
	assert.equal(percent(grokWindows({ config: { creditUsagePercent: 101 } }, now)[0]), 100);
});
