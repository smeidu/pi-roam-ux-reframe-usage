import { reframePlugin } from "./plugin.ts";

export const messages = reframePlugin.messages({
	en: {
		usage: "UX-reframe · Usage",
		usageDescription:
			"Show limits for this Pi’s connected accounts. Claude Pro/Max, Grok and Codex use unofficial endpoints. Radius shows monthly usage, OpenRouter its spending limit and balance.",
		credits: "Subscription credits",
		budget: "Spending limit",
		balance: "Account balance",
		spent: "This month",
		left: "left",
		monthly: "Monthly allowance",
		week: "Week",
		used: "used",
		resets: "Resets",
		unavailable: "Quota unavailable",
		loading: "Checking quota…",
	},
	de: {
		usage: "UX-reframe · Nutzung",
		usageDescription:
			"Kontingente der verbundenen Konten dieses Pi anzeigen. Claude Pro/Max, Grok und Codex nutzen inoffizielle Schnittstellen. Radius zeigt den Monatsverbrauch, OpenRouter Ausgabenlimit und Guthaben.",
		credits: "Abo-Guthaben",
		budget: "Ausgabenlimit",
		balance: "Kontoguthaben",
		spent: "Dieser Monat",
		left: "übrig",
		monthly: "Monatskontingent",
		week: "Woche",
		used: "genutzt",
		resets: "Zurücksetzung",
		unavailable: "Kontingent nicht verfügbar",
		loading: "Kontingent wird geladen…",
	},
});
