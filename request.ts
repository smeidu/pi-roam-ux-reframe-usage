import { record } from "./readings.ts";
// Never forward a provider's custom headers or follow a configured gateway.
export function quotaRequest(claude: boolean, auth: { apiKey?: string | undefined; baseUrl?: string | undefined }) {
	const endpoint = new URL(
		claude ? "https://api.anthropic.com/api/oauth/usage" : "https://chatgpt.com/backend-api/wham/usage",
	);
	if (!auth.apiKey || (auth.baseUrl && new URL(auth.baseUrl).origin !== endpoint.origin)) return null;
	const headers = new Headers({ Authorization: `Bearer ${auth.apiKey}`, Accept: "application/json" });
	if (claude) {
		headers.set("anthropic-beta", "oauth-2025-04-20");
	} else {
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
