import { record, type SubscriptionType } from "./readings.ts";
import { QuotaError } from "./shared.ts";

// Never forward a provider's custom headers or follow a configured gateway.
export function quotaRequest(
	type: SubscriptionType,
	auth: { apiKey?: string | undefined; baseUrl?: string | undefined },
) {
	const endpoint = new URL(
		type === "openrouter"
			? "https://openrouter.ai/api/v1/key"
			: type === "xai"
				? "https://cli-chat-proxy.grok.com/v1/billing?format=credits"
				: type === "anthropic"
					? "https://api.anthropic.com/api/oauth/usage"
					: "https://chatgpt.com/backend-api/wham/usage",
	);
	const modelOrigin = type === "xai" ? "https://api.x.ai" : endpoint.origin;
	if (!auth.apiKey || (auth.baseUrl && new URL(auth.baseUrl).origin !== modelOrigin)) return null;
	const headers = new Headers({
		Authorization: `Bearer ${auth.apiKey}`,
		Accept: "application/json",
		"User-Agent": "pi-roam-ux-reframe-usage",
	});
	if (type === "xai") {
		headers.set("x-xai-token-auth", "xai-grok-cli");
	} else if (type === "anthropic") {
		headers.set("anthropic-beta", "oauth-2025-04-20");
	} else if (type === "openai-codex") {
		// Match Codex's account selection; never use claim data to decide access.
		const payload = auth.apiKey.split(".")[1];
		if (payload) {
			const claims = record(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
			const accountId = record(claims["https://api.openai.com/auth"]).chatgpt_account_id;
			if (typeof accountId === "string") headers.set("ChatGPT-Account-Id", accountId);
		}
	}
	return { endpoint, headers };
}

/** An answer's JSON. Failures carry a status at most, never a provider's words. */
export async function fetchJson(url: URL, headers: Headers, signal: AbortSignal): Promise<unknown> {
	// A redirect would carry the token elsewhere.
	const response = await fetch(url, { headers, redirect: "error", signal });
	if (response.ok)
		return response.json().catch(() => {
			throw new QuotaError("the answer was unreadable");
		});
	void response.body?.cancel().catch(() => {});
	const limited = response.status === 429;
	throw new QuotaError(`HTTP ${response.status}`, { limited, waitMs: limited ? retryAfter(response.headers) : 0 });
}

/** `Retry-After` (seconds or a date) in milliseconds, a day at most. */
function retryAfter(headers: Headers, now = Date.now()): number {
	const value = headers.get("retry-after") ?? "";
	const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - now;
	return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 86_400_000) : 0;
}
