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
	Session,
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
const Windows = arr(Window, { max: 2 });
export const Usage = reframePlugin.remote("usage-reader", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		radius: method(obj({}), Windows),
		subscription: method(obj({ session: SessionId, conversation: ConversationKey, provider: ProviderId }), Windows),
	},
});

// Only the server can ask an existing conversation's worker for a provider reading.
export const SubscriptionReader = reframePlugin.remote("subscription-reader", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: { read: method(obj({ provider: ProviderId }), Windows) },
});
