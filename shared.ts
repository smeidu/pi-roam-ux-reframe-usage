// One reading per account for the whole Pi, however many threads and pages show it. Providers refuse accounts that are
// asked too often (HTTP 429), so a good reading rests, a failure waits longer each time, and the last good figures stay.
import type { Reading, WindowUsage } from "./usage.ts";

const MINUTE = 60_000;
/** How long a good reading answers before the provider is asked again. */
export const FRESH_MS = 5 * MINUTE;
/** The longest wait after repeated failures. */
export const LONGEST_WAIT_MS = 60 * MINUTE;
/** How long the last good figures are still shown while newer ones can't be read. */
export const KEEP_MS = 180 * MINUTE;

/**
 * Why a reading failed, in fixed words that are safe to log. `limited`: the provider asked us to wait. `unasked`: the
 * sign-in failed before any request, so looking again soon costs nothing.
 */
export class QuotaError extends Error {
	readonly limited: boolean;
	readonly unasked: boolean;
	readonly waitMs: number;
	constructor(message: string, { limited = false, unasked = false, waitMs = 0 } = {}) {
		super(message);
		this.limited = limited;
		this.unasked = unasked;
		this.waitMs = waitMs;
	}
}

/** What may still be shown: nothing too old, and no window that has started again since. */
export function current({ rows, at }: Reading, now = Date.now()): Reading {
	const kept: WindowUsage[] =
		at === null || now - at >= KEEP_MS ? [] : rows.filter(({ reset }) => reset === null || reset > now);
	return { rows: kept, at: kept.length ? at : null };
}

type Entry = { reading: Reading; dueAt: number; failures: number; reported: string | undefined };

export class SharedReadings {
	readonly #entries = new Map<string, Entry>();
	readonly #running = new Map<string, Promise<void>>();
	readonly #report: (key: string, error: QuotaError) => void;
	readonly #now: () => number;

	constructor(report: (key: string, error: QuotaError) => void, now: () => number = Date.now) {
		this.#report = report;
		this.#now = now;
	}

	/** The account's figures now. Only a caller with nothing to show waits for a request; others get the newer one next. */
	async read(key: string, load: () => Promise<WindowUsage[]>): Promise<Reading> {
		let entry = this.#entries.get(key);
		if (!entry) {
			entry = { reading: { rows: [], at: null }, dueAt: 0, failures: 0, reported: undefined };
			this.#entries.set(key, entry);
		}
		if (this.#now() >= entry.dueAt && !this.#running.has(key)) {
			const run = this.#load(key, entry, load).finally(() => this.#running.delete(key));
			this.#running.set(key, run);
		}
		const kept = current(entry.reading, this.#now());
		if (kept.rows.length) return kept;
		await this.#running.get(key);
		return current(entry.reading, this.#now());
	}

	async #load(key: string, entry: Entry, load: () => Promise<WindowUsage[]>): Promise<void> {
		try {
			const rows = await load();
			if (!rows.length) throw new QuotaError("the answer had no limits");
			const now = this.#now();
			entry.reading = { rows, at: now };
			entry.failures = 0;
			entry.reported = undefined;
			// A window that starts again before then is worth asking for, but never more than once a minute.
			const resets = rows.flatMap(({ reset }) => (reset === null ? [] : [reset + 1000]));
			entry.dueAt = Math.max(now + MINUTE, Math.min(now + FRESH_MS, ...resets));
		} catch (error) {
			const why = error instanceof QuotaError ? error : new QuotaError("the provider could not be reached");
			const wait = (why.limited ? FRESH_MS : MINUTE) * 2 ** Math.min(entry.failures, 6);
			if (!why.unasked) entry.failures++;
			entry.dueAt = this.#now() + (why.unasked ? MINUTE : Math.max(Math.min(wait, LONGEST_WAIT_MS), why.waitMs));
			// Once per reason until it works again.
			if (entry.reported !== why.message) this.#report(key, why);
			entry.reported = why.message;
		}
	}
}
