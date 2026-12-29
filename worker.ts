import { allow, constant, defineFacet, deny } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { type InterfaceHeld, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { claudeWindows, codexWindows } from "./readings.ts";
import { quotaRequest } from "./request.ts";
import { SubscriptionReader, type WindowUsage } from "./usage.ts";

// A single read on demand. No background scan of sign-ins, no bearer in state or logs.
export default defineFacet((host, self) => {
	let held: readonly InterfaceHeld<typeof ModelProvider>[] = [];
	thingHarness(self, ModelProvider, (things) => {
		held = things;
		return {};
	});
	const cache = new WeakMap<object, { at: number; rows: WindowUsage[] }>();
	host.serve(
		SubscriptionReader,
		() => ({
			read: async ({ provider }, ctx) => {
				const account = held.find((item) => item.thing === provider);
				if (!account || !account.granted.has("use")) return [];
				const claude = account.kind === "pi.providers.anthropic";
				if (!claude && account.kind !== "pi.providers.openai-codex") return [];
				const ref = account.ref;
				try {
					const info = ref.info.value;
					if (
						info.providerType !== (claude ? "anthropic" : "openai-codex") ||
						info.method !== "oauth" ||
						info.status !== "signedIn" ||
						!ref.authorize
					)
						return [];
					const cached = cache.get(info);
					if (
						cached &&
						Date.now() - cached.at < 120000 &&
						cached.rows.every((row) => !row.reset || row.reset > Date.now())
					)
						return cached.rows;
					const { auth } = await ref.authorize({}, ctx);
					const request = quotaRequest(claude, auth);
					if (!request) return [];
					const { endpoint, headers } = request;
					const timeout = AbortSignal.timeout(10000);
					const response = await fetch(endpoint, {
						headers,
						redirect: "error",
						signal: ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeout]) : timeout,
					});
					if (!response.ok) return [];
					const rows = (claude ? claudeWindows : codexWindows)(await response.json());
					if (!held.includes(account) || !account.granted.has("use") || ref.info.value !== info) return [];
					cache.set(info, { at: Date.now(), rows });
					return rows;
				} catch {
					return [];
				}
			},
		}),
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("UX-reframe: server only")),
		},
	);
});
