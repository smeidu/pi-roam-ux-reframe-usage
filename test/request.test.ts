import assert from "node:assert/strict";
import { it } from "node:test";
import { quotaRequest } from "../request.ts";

it("routes Claude OAuth only to Anthropic without Codex headers", () => {
	const req = quotaRequest(true, { apiKey: "fake.token", baseUrl: "https://api.anthropic.com/v1" });
	assert.ok(req);
	assert.equal(req.endpoint.href, "https://api.anthropic.com/api/oauth/usage");
	assert.equal(req.headers.get("authorization"), "Bearer fake.token");
	assert.equal(req.headers.get("anthropic-beta"), "oauth-2025-04-20");
	assert.equal(req.headers.has("ChatGPT-Account-Id"), false);
});
it("rejects missing credentials, cross-provider origins and custom gateways", () => {
	assert.equal(quotaRequest(true, {}), null);
	for (const baseUrl of ["https://chatgpt.com", "https://api.anthropic.com.example.org", "http://api.anthropic.com"])
		assert.equal(quotaRequest(true, { apiKey: "fake", baseUrl }), null);
	assert.equal(quotaRequest(false, { apiKey: "fake", baseUrl: "https://api.anthropic.com" }), null);
});
