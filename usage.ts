// Only usage numbers cross the plugin boundary; never provider responses or sign-ins.
import {
	arr,
	bool,
	method,
	nul,
	num,
	obj,
	oneOf,
	Server,
	SessionId,
	type Static,
	union,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { reframePlugin } from "./plugin.ts";

export const UsageEnabled = reframePlugin.preference<boolean>("usage", {
	version: 1,
	schema: bool(),
	default: false,
});

const Window = obj({
	period: oneOf("month", "5h", "week", "credits", "budget", "balance", "spent"),
	used: num({ min: 0 }),
	limit: num({ min: 0 }),
	reset: union([num(), nul()]),
});
export type WindowUsage = Static<typeof Window>;
/** An account's figures and when they were read; nothing to show: no rows. */
const Reading = obj({ rows: arr(Window, { max: 2 }), at: union([num(), nul()]) });
export type Reading = Static<typeof Reading>;
export const Usage = reframePlugin.remote("usage-reader", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		radius: method(obj({}), Reading),
		subscription: method(obj({ session: SessionId, conversation: ConversationKey, provider: ProviderId }), Reading),
	},
});
