import {
	BACKGROUND_CONTEXT,
	defineFacet,
	PI_WORKSPACE,
	reportError,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { admitOwner, ServerRuntime, Things, thingAs } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { RadiusAccess } from "@earendil-works/pi-roam/v1/server/radius";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import {
	claudeWindows,
	codexWindows,
	grokWindows,
	openrouterWindows,
	radiusWindows,
	subscriptionType,
} from "./readings.ts";
import { fetchJson, quotaRequest } from "./request.ts";
import { QuotaError, SharedReadings } from "./shared.ts";
import { type Reading, Usage, UsageEnabled } from "./usage.ts";

const NOTHING: Reading = { rows: [], at: null };

export default defineFacet((host, self) => {
	self.contribute(Preferences, [UsageEnabled]);
	// Shared by every thread and page. The log says which kind of account failed and why, never whose.
	const readings = new SharedReadings((key, error) => reportError(`usage: ${key.split(" ")[0]}`, error.message));
	host.serve(
		Usage,
		(_params, _principal, _admitted, reader) => {
			const radius = reader.registry(RadiusAccess);
			const runtime = reader.registry(ServerRuntime);
			const asProvider = thingAs(reader, ModelProvider);
			const optedIn = reader.get(MyPreferences, { key: UsageEnabled.name });
			const allowed = () => optedIn.current.value.value === true;
			return {
				radius: async () => {
					const access = radius.value;
					if (!allowed() || !access?.principal || !access.organization) return NOTHING;
					const { principal, organization, gateway } = access;
					const url = new URL(`/v1/organizations/${encodeURIComponent(organization)}/billing/membership`, gateway);
					if (url.protocol !== "https:") return NOTHING;
					// A page that leaves doesn't end a reading others wait for.
					return readings.read(`radius ${url.href} ${principal}`, async () => {
						const signal = AbortSignal.timeout(15000);
						const token = await access.token(withAbortSignal(signal, BACKGROUND_CONTEXT));
						const headers = new Headers({ Authorization: `Bearer ${token}`, Accept: "application/json" });
						return radiusWindows(await fetchJson(url, headers, signal), principal);
					});
				},
				subscription: async ({ session, conversation, provider }, ctx) => {
					if (!allowed()) return NOTHING;
					// The viewer's own access to the conversation, whose chosen provider is the only one read.
					const choice = await ctx.get(ConversationChoice, { session, conversation });
					if (choice.model.value?.provider !== provider) return NOTHING;
					const kind = await (await ctx.get(Things, {})).kindOf({ thing: provider }, ctx);
					const type = subscriptionType(kind ?? undefined);
					if (!type) return NOTHING;
					return readings.read(`${type} ${provider}`, () => {
						const signal = AbortSignal.timeout(15000);
						return runtime.value.host.root(
							async (root) => {
								const account = await asProvider({ workspace: PI_WORKSPACE, thing: provider }, root);
								const info = account.info.value;
								if (info.status !== "signedIn")
									throw new QuotaError("the account needs to sign in again", { unasked: true });
								// An OpenRouter key reads its own limits; the other providers need a subscription sign-in.
								if (info.providerType !== type || (info.method !== "oauth" && type !== "openrouter"))
									throw new QuotaError("not a subscription sign-in", { unasked: true });
								const answer = await account.authorize?.({}, root).catch(() => undefined);
								const request = answer && quotaRequest(type, answer.auth);
								if (!request) throw new QuotaError("no sign-in to read the limits with", { unasked: true });
								const { endpoint, headers } = request;
								if (type === "openrouter") {
									// Many keys may not read the account balance: that must not hide the key's own limit.
									const [key, credits] = await Promise.all([
										fetchJson(endpoint, headers, signal),
										fetchJson(new URL("https://openrouter.ai/api/v1/credits"), headers, signal).catch(
											() => undefined,
										),
									]);
									return openrouterWindows(key, credits);
								}
								const windows = { anthropic: claudeWindows, "openai-codex": codexWindows, xai: grokWindows }[
									type
								];
								return windows(await fetchJson(endpoint, headers, signal));
							},
							withAbortSignal(signal, BACKGROUND_CONTEXT),
						);
					});
				},
			};
		},
		{ admit: admitOwner },
	);
});
