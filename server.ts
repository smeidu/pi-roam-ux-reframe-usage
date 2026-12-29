import { defineFacet, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { admitOwner, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { RadiusAccess } from "@earendil-works/pi-roam/v1/server/radius";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import { radiusWindows } from "./readings.ts";
import { SubscriptionReader, Usage, UsageEnabled, type WindowUsage } from "./usage.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [UsageEnabled]);
	host.serve(
		Usage,
		(_params, _principal, _admitted, reader) => {
			const radius = reader.registry(RadiusAccess);
			const runtime = reader.registry(ServerRuntime);
			const optedIn = reader.get(MyPreferences, { key: UsageEnabled.name });
			const allowed = () => optedIn.current.value.value === true;
			let cached: { at: number; rows: WindowUsage[] } | undefined;
			reader.on(radius, () => {
				cached = undefined;
			});
			return {
				radius: async (_args, ctx) => {
					const access = radius.value;
					if (!allowed() || !access || !access.principal || !access.organization) return [];
					if (cached && Date.now() - cached.at < 60000 && (cached.rows[0]?.reset ?? 0) > Date.now())
						return cached.rows;
					try {
						const url = new URL(
							`/v1/organizations/${encodeURIComponent(access.organization)}/billing/membership`,
							access.gateway,
						);
						if (url.protocol !== "https:") return [];
						const token = await access.token(ctx);
						if (!allowed() || radius.value !== access) return [];
						const timeout = AbortSignal.timeout(10000);
						const response = await fetch(url, {
							headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
							redirect: "error",
							signal: ctx.abortSignal ? AbortSignal.any([ctx.abortSignal, timeout]) : timeout,
						});
						if (!response.ok) return [];
						const rows = radiusWindows(await response.json(), access.principal);
						if (!allowed() || radius.value !== access) return [];
						cached = { at: Date.now(), rows };
						return rows;
					} catch {
						return [];
					}
				},
				subscription: async ({ session, conversation, provider }, ctx) => {
					if (!allowed()) return [];
					try {
						// Authorize the conversation as the viewer before asking its worker as the server.
						const choice = await ctx.get(ConversationChoice, { session, conversation });
						if (choice.model.value?.provider !== provider) return [];
						const rows = await runtime.value.host.root(
							async (root) => {
								const worker = await root.get(SubscriptionReader, { session });
								return worker.read({ provider }, root);
							},
							withAbortSignal(AbortSignal.timeout(15000), ctx),
						);
						return allowed() && choice.model.value?.provider === provider ? rows : [];
					} catch {
						return [];
					}
				},
			};
		},
		{ admit: admitOwner },
	);
});
