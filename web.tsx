import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { messages as chrome } from "@earendil-works/pi-roam/v1/web/chrome";
import { preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { messages } from "./messages.ts";
import { UsageEnabled } from "./usage.ts";
import { installUsage, UsageSwitch } from "./usage-web.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	preferenceView(self, {
		preference: UsageEnabled,
		group: chrome.message("appearance"),
		title: messages.message("usage"),
		description: messages.message("usageDescription"),
		component: UsageSwitch,
	});
	installUsage(self);
});
