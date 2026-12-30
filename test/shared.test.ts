import assert from "node:assert/strict";
import { it } from "node:test";
import { fetchJson } from "../request.ts";
import { FRESH_MS, KEEP_MS, LONGEST_WAIT_MS, QuotaError, SharedReadings } from "../shared.ts";
import type { WindowUsage } from "../usage.ts";

const MINUTE = 60_000;
function setup() {
	const t = { now: 1_800_000_000_000, asked: 0, reports: [] as string[] };
	const row = (used: number, reset: number | null = null): WindowUsage => ({
		period: "week",
		used,
		limit: 100,
		reset,
	});
	let next: () => Promise<WindowUsage[]> = async () => [row(10)];
	const readings = new SharedReadings(
		(_key, error) => t.reports.push(error.message),
		() => t.now,
	);
	const read = () =>
		readings.read("claude one", () => {
			t.asked++;
			return next();
		});
	/** Reads, lets a request behind it finish, and reads what is shown then. */
	const settled = async () => {
		await read();
		await new Promise(setImmediate);
		return (await read()).rows.map(({ used }) => used);
	};
	const answer = (to: typeof next) => {
		next = to;
	};
	return { t, row, read, settled, answer };
}

it("asks once for many threads at once and again only when the reading is old", async () => {
	const { t, read, settled } = setup();
	await Promise.all(Array.from({ length: 12 }, read));
	t.now += FRESH_MS - 1;
	await settled();
	assert.equal(t.asked, 1);
	t.now += 1;
	await settled();
	assert.equal(t.asked, 2);
});
it("keeps the last figures through refusals, waits longer each time and recovers", async () => {
	const { t, row, settled, answer } = setup();
	assert.deepEqual(await settled(), [10]);
	answer(async () => {
		throw new QuotaError("HTTP 429", { limited: true });
	});
	t.now += FRESH_MS;
	assert.deepEqual(await settled(), [10]);
	assert.equal(t.asked, 2);
	t.now += FRESH_MS - 1;
	await settled();
	assert.equal(t.asked, 2, "waits after a refusal");
	t.now += 1;
	await settled();
	assert.equal(t.asked, 3);
	t.now += FRESH_MS;
	await settled();
	assert.equal(t.asked, 3, "waits longer after the second");
	assert.deepEqual(t.reports, ["HTTP 429"], "logged once");
	answer(async () => [row(30)]);
	t.now += FRESH_MS;
	assert.deepEqual(await settled(), [30]);
});
it("honours Retry-After, and never waits longer than an hour without one", async () => {
	const { t, settled, answer } = setup();
	answer(async () => {
		throw new QuotaError("HTTP 429", { limited: true, waitMs: 120 * MINUTE });
	});
	assert.deepEqual(await settled(), []);
	t.now += 119 * MINUTE;
	await settled();
	assert.equal(t.asked, 1);
	answer(async () => {
		throw new Error("secret words");
	});
	for (let asked = 2; asked < 12; asked++) {
		t.now += LONGEST_WAIT_MS + MINUTE;
		await settled();
		assert.equal(t.asked, asked);
	}
	assert.ok(!t.reports.join().includes("secret"));
});
it("looks again every minute while the sign-in is the problem", async () => {
	const { t, settled, answer } = setup();
	answer(async () => {
		throw new QuotaError("sign in", { unasked: true });
	});
	for (let asked = 1; asked < 8; asked++) {
		await settled();
		assert.equal(t.asked, asked);
		t.now += MINUTE;
	}
});
it("shows no figures of a window that started again, nor very old ones", async () => {
	const { t, row, settled, answer } = setup();
	answer(async () => [row(80, t.now + 2 * MINUTE), { ...row(40), period: "5h" }]);
	assert.deepEqual(await settled(), [80, 40]);
	answer(async () => []);
	t.now += 2 * MINUTE + 1000;
	assert.deepEqual(await settled(), [40]);
	assert.equal(t.asked, 2, "asked at the reset");
	t.now += KEEP_MS;
	assert.deepEqual(await settled(), []);
});
it("reads the status and Retry-After of a refusal", async (t) => {
	const answer = { status: 429, headers: { "retry-after": "90" } };
	t.mock.method(globalThis, "fetch", async () => new Response("words", answer));
	const ask = () => fetchJson(new URL("https://example.org"), new Headers(), AbortSignal.timeout(1000));
	await assert.rejects(ask(), { message: "HTTP 429", limited: true, waitMs: 90_000 });
	answer.headers["retry-after"] = "0";
	await assert.rejects(ask(), { limited: true, waitMs: 0 });
	answer.status = 401;
	await assert.rejects(ask(), { message: "HTTP 401", limited: false, waitMs: 0 });
});
