import assert from "node:assert/strict";
import { it } from "node:test";
import { quotaRequest } from "../request.ts";

it("routes Claude OAuth only to Anthropic without Codex headers", () => {
	const req = quotaRequest("anthropic", { apiKey: "fake.token", baseUrl: "https://api.anthropic.com/v1" });
	assert.ok(req);
	assert.equal(req.endpoint.href, "https://api.anthropic.com/api/oauth/usage");
	assert.equal(req.headers.get("authorization"), "Bearer fake.token");
	assert.equal(req.headers.get("anthropic-beta"), "oauth-2025-04-20");
	assert.equal(req.headers.has("ChatGPT-Account-Id"), false);
});
it("rejects missing credentials, cross-provider origins and custom gateways", () => {
	assert.equal(quotaRequest("anthropic", {}), null);
	for (const baseUrl of ["https://chatgpt.com", "https://api.anthropic.com.example.org", "http://api.anthropic.com"])
		assert.equal(quotaRequest("anthropic", { apiKey: "fake", baseUrl }), null);
	assert.equal(quotaRequest("openai-codex", { apiKey: "fake", baseUrl: "https://api.anthropic.com" }), null);
});
it("routes xAI OAuth to the Grok billing endpoint only for the native model origin", () => {
	const req = quotaRequest("xai", { apiKey: "fake.token", baseUrl: "https://api.x.ai/v1" });
	assert.ok(req);
	assert.equal(req.endpoint.href, "https://cli-chat-proxy.grok.com/v1/billing?format=credits");
	assert.equal(req.headers.get("x-xai-token-auth"), "xai-grok-cli");
	assert.equal(req.headers.get("authorization"), "Bearer fake.token");
	assert.equal(req.headers.has("anthropic-beta"), false);
	assert.equal(quotaRequest("xai", { apiKey: "fake", baseUrl: "https://api.x.ai.example.org" }), null);
});
it("reads an OpenRouter key's limits only from OpenRouter", () => {
	const req = quotaRequest("openrouter", { apiKey: "sk-or-v1.fake", baseUrl: "https://openrouter.ai/api/v1" });
	assert.ok(req);
	assert.equal(req.endpoint.href, "https://openrouter.ai/api/v1/key");
	assert.deepEqual([...req.headers.keys()].sort(), ["accept", "authorization", "user-agent"]);
	assert.equal(quotaRequest("openrouter", { apiKey: "fake", baseUrl: "https://gateway.example.org" }), null);
});
