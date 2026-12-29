import type { WindowUsage } from "./usage.ts";

export function record(input: unknown): Record<string, unknown> {
	return typeof input === "object" && input !== null && !Array.isArray(input)
		? (input as Record<string, unknown>)
		: {};
}

function valid(value: unknown): value is number {
	return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

// A seat's monthly allowance is not the organization's balance or a spending budget.
export function radiusWindows(input: unknown, principal: string, now = Date.now()): WindowUsage[] {
	const data = record(input);
	if (
		data.ok !== true ||
		data.currency !== "USD" ||
		record(data.capabilities).manage !== true ||
		!Array.isArray(data.seats)
	)
		return [];
	const plan = record(data.membership);
	if (plan.status !== "active") return [];
	const seat = data.seats.map(record).find((row) => row.principal_id === principal);
	if (!seat || !valid(seat.used) || !valid(seat.allowance) || seat.allowance === 0) return [];
	const reset = typeof plan.current_period_end === "string" ? Date.parse(plan.current_period_end) : NaN;
	if (!Number.isFinite(reset) || reset <= now) return [];
	return [{ period: "month", used: seat.used, limit: seat.allowance, reset }];
}

// Classify by actual duration: on some plans the primary window is weekly.
export function codexWindows(input: unknown, now = Date.now()): WindowUsage[] {
	const rate = record(record(input).rate_limit);
	const windows: WindowUsage[] = [];
	for (const raw of [rate.primary_window, rate.secondary_window]) {
		const row = record(raw);
		const period =
			row.limit_window_seconds === 18000 ? "5h" : row.limit_window_seconds === 604800 ? "week" : undefined;
		if (!period || !valid(row.used_percent) || windows.some((w) => w.period === period)) continue;
		const reset = valid(row.reset_at)
			? row.reset_at * 1000
			: valid(row.reset_after_seconds)
				? now + row.reset_after_seconds * 1000
				: null;
		if (reset !== null && (reset <= now || reset > 8640000000000000)) continue;
		windows.push({ period, used: row.used_percent, limit: 100, reset });
	}
	return windows.sort((a, b) => (a.period === b.period ? 0 : a.period === "5h" ? -1 : 1));
}

export function percent(row: WindowUsage): number {
	if (row.limit === 0) return 100;
	return Math.min(100, Math.round(100 * (row.used / row.limit)));
}

// Only account-wide limits. Model-specific and extra usage are separate budgets.
export function claudeWindows(input: unknown, now = Date.now()): WindowUsage[] {
	const data = record(input);
	const rows: WindowUsage[] = [];
	for (const [field, period] of [
		["five_hour", "5h"],
		["seven_day", "week"],
	] as const) {
		const { utilization, resets_at } = record(data[field]);
		if (!valid(utilization) || utilization > 100) continue;
		const reset = resets_at == null ? null : typeof resets_at === "string" ? Date.parse(resets_at) : NaN;
		if (reset !== null && (!Number.isFinite(reset) || reset <= now)) continue;
		rows.push({ period, used: utilization, limit: 100, reset });
	}
	return rows;
}

export function subscriptionType(kind: string | undefined) {
	switch (kind) {
		case "pi.providers.anthropic":
			return "anthropic";
		case "pi.providers.openai-codex":
			return "openai-codex";
		case "pi.providers.xai":
			return "xai";
		case "pi.providers.openrouter":
			return "openrouter";
		default:
			return undefined;
	}
}
export type SubscriptionType = NonNullable<ReturnType<typeof subscriptionType>>;

// A Grok credit period need not be a calendar month. Never infer usage from paid overages.
export function grokWindows(input: unknown, now = Date.now()): WindowUsage[] {
	const config = record(record(input).config);
	const used = config.creditUsagePercent;
	if (!valid(used) || used > 100) return [];
	const end = record(config.currentPeriod).end ?? config.billingPeriodEnd;
	const reset = end == null ? null : typeof end === "string" ? Date.parse(end) : NaN;
	if (reset !== null && (!Number.isFinite(reset) || reset <= now)) return [];
	return [{ period: "credits", used, limit: 100, reset }];
}

// USD. The budget that blocks requests first, then the account balance; month-to-date spending only without either.
export function openrouterWindows(keyInput: unknown, creditsInput: unknown, now = Date.now()): WindowUsage[] {
	const key = record(record(keyInput).data);
	const credits = record(record(creditsInput).data);
	const rows: WindowUsage[] = [];
	const budget = record(key.effective_budget);
	if (valid(budget.limit_usd) && valid(budget.spend_usd)) {
		const end = budget.resets_at;
		const reset = end == null ? null : typeof end === "string" ? Date.parse(end) : NaN;
		if (reset === null || (Number.isFinite(reset) && reset > now))
			rows.push({ period: "budget", used: budget.spend_usd, limit: budget.limit_usd, reset });
	} else if (valid(key.limit) && valid(key.limit_remaining)) {
		// All-time usage doesn't match a limit that resets: derive what this window used.
		rows.push({
			period: "budget",
			used: Math.max(0, key.limit - key.limit_remaining),
			limit: key.limit,
			reset: null,
		});
	}
	if (valid(credits.total_credits) && valid(credits.total_usage))
		rows.push({ period: "balance", used: credits.total_usage, limit: credits.total_credits, reset: null });
	if (!rows.length && valid(key.usage_monthly))
		rows.push({ period: "spent", used: key.usage_monthly, limit: 0, reset: null });
	return rows;
}
