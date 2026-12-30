import { type FacetSelf, idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import {
	createPortal,
	ErrorLine,
	pageHold,
	SwitchRow,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { percent, type SubscriptionType, subscriptionType } from "./readings.ts";
import { current, FRESH_MS } from "./shared.ts";
import { type Reading, Usage, UsageEnabled, type WindowUsage } from "./usage.ts";
import "./usage.css";

export function installUsage(self: FacetSelf) {
	pageHold(self, HomeUsage);
	composerPart(self, { slot: "footer", part: "smeidu.reframe.usage.footer", component: UsageFooter });
}

function useOwner() {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

export function UsageSwitch({ label, description }: PreferenceControlProps) {
	const owner = useOwner();
	const [show, setShow] = usePreference(UsageEnabled);
	const save = useAction();
	if (!owner) return null;
	return (
		<>
			<SwitchRow
				label={label}
				description={description}
				checked={show}
				disabled={save.pending}
				data={{ "data-rfu-switch": "" }}
				onChange={(on) => save.run((ctx) => setShow(on, ctx))}
			/>
			{save.error === undefined ? null : (
				<li>
					<ErrorLine text={save.error} />
				</li>
			)}
		</>
	);
}

function useUsageEnabled() {
	const owner = useOwner();
	const [usage] = usePreference(UsageEnabled);
	return owner && usage;
}

// Home exposes tiles, not a Radius row slot. Mount only under the signed-in account;
// if the Home markup changes leave the native rows alone.
function HomeUsage() {
	const on = useUsageEnabled();
	const [target, setTarget] = useState<HTMLElement | null>(null);
	useEffect(() => {
		if (!on) return;
		const mount = document.createElement("div");
		mount.dataset.rfuHome = "";
		const sync = () => {
			const account = document.querySelector("[data-home-radius] > p");
			if (account && account.nextElementSibling !== mount) account.after(mount);
			if (!account) mount.remove();
			setTarget(account ? mount : null);
		};
		const observer = new MutationObserver(() => {
			if (!mount.isConnected || !mount.closest("[data-home-radius]")) sync();
		});
		sync();
		observer.observe(document.body, { subtree: true, childList: true });
		return () => {
			observer.disconnect();
			mount.remove();
			setTarget(null);
		};
	}, [on]);
	return on && target ? createPortal(<Meter source="radius" home />, target) : null;
}

type Thread = { session: SessionId; conversation: ConversationKey };
function UsageFooter({ where }: ComposerButtonProps) {
	const on = useUsageEnabled();
	return on && where.session && where.conversation ? (
		<ThreadUsage
			key={`${where.session}:${where.conversation}`}
			session={where.session}
			conversation={where.conversation}
		/>
	) : null;
}

function ThreadUsage({ session, conversation }: Thread) {
	const choice = useHeld(ConversationChoice, { session, conversation }, ["model"]);
	const listed = useThings(session, { kind: ModelProvider });
	// A reconnect loads both again: keep the meter meanwhile.
	const last = useRef<{ provider: ProviderId; kind: string | undefined }>(undefined);
	if (choice.kind === "ready" && listed.kind === "ready") {
		const chosen = choice.held.data.model?.provider;
		const row = listed.rows.find((each) => idOf(ModelProvider, each) === chosen);
		last.current = chosen && { provider: chosen, kind: row?.kind };
	} else if (choice.kind === "unavailable") last.current = undefined;
	if (!last.current) return null;
	const { provider, kind } = last.current;
	if (kind === "pi.radius.models") return <Meter source="radius" key={provider} />;
	const type = subscriptionType(kind);
	if (type)
		return (
			<Meter
				source={type}
				key={`${session}:${conversation}:${provider}`}
				session={session}
				conversation={conversation}
				provider={provider}
			/>
		);
	return null;
}

type Source = { source: "radius"; home?: boolean } | ({ source: SubscriptionType; provider: ProviderId } & Thread);
function Meter(props: Source) {
	const hold = useHeld(Usage, {}, []);
	const { overlap } = useAction(hold.kind === "ready" ? hold.held : undefined);
	const read = hold.kind === "ready" ? hold.held.plain : undefined;
	const [reading, setReading] = useState<Reading>({ rows: [], at: null });
	const { session, conversation, provider } =
		props.source !== "radius" ? props : { session: undefined, conversation: undefined, provider: undefined };
	useEffect(() => {
		if (!read) return;
		let disposed = false;
		let pending = false;
		let misses = 0;
		let timer: ReturnType<typeof setTimeout>;
		const refresh = async () => {
			if (document.hidden || disposed || pending) return;
			pending = true;
			clearTimeout(timer);
			const result = await overlap((ctx) =>
				session && conversation && provider
					? read.subscription({ session, conversation, provider }, ctx)
					: read.radius({}, ctx),
			);
			if (disposed) return;
			pending = false;
			// The server decides when a provider is asked; asking the server is cheap. Without an answer the last
			// figures stay while they hold, and a page that has none looks again soon.
			const found = result.kind === "done" ? result.value : undefined;
			setReading((before) => current(found?.rows.length ? found : before));
			misses = found?.rows.length ? 0 : misses + 1;
			const next = [60000, 3000, 10000, 30000][misses] ?? 60000;
			timer = setTimeout(refresh, next);
		};
		void refresh();
		document.addEventListener("visibilitychange", refresh);
		return () => {
			disposed = true;
			clearTimeout(timer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [read, overlap, session, conversation, provider]);
	// Nothing to show: leave the space empty.
	if (hold.kind === "unavailable" || !reading.rows.length) return null;
	return props.source === "radius" && props.home ? (
		<Allowance row={reading.rows[0]} />
	) : (
		<Compact reading={reading} source={props.source} />
	);
}

function money(value: number) {
	return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(value);
}

function when(reset: number) {
	return new Date(reset).toLocaleString(undefined, {
		month: "short",
		day: "numeric",
		hour: "numeric",
		minute: "2-digit",
	});
}

function Allowance({ row }: { row: WindowUsage }) {
	const { t } = useMessages(messages);
	return (
		<div className="rfu-allowance">
			<div>
				<strong>{t("monthly")}</strong>
				<span>
					{percent(row)}% {t("used")}
				</span>
			</div>
			<progress aria-label={t("monthly")} max={row.limit} value={row.used} />
			<div>
				<span>
					{money(row.used)} / {money(row.limit)}
				</span>
				{row.reset && (
					<span>
						{t("resets")} {when(row.reset)}
					</span>
				)}
			</div>
		</div>
	);
}

function Compact({ reading: { rows, at }, source }: { reading: Reading; source: Source["source"] }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const radius = rows[0].period === "month";
	const name = {
		radius: "Radius",
		anthropic: "Claude",
		"openai-codex": "Codex",
		xai: "xAI · Grok",
		openrouter: "OpenRouter",
	}[source];
	const label = (row: WindowUsage) =>
		({
			credits: t("credits"),
			month: t("monthly"),
			week: t("week"),
			"5h": "5h",
			budget: t("budget"),
			balance: t("balance"),
			spent: t("spent"),
		})[row.period];
	// A balance or plain spending has no limit to draw a bar against.
	const amount = (row: WindowUsage) =>
		row.period === "balance"
			? `${money(Math.max(0, row.limit - row.used))} ${t("left")}`
			: row.period === "spent"
				? `${money(row.used)} ${t("used")}`
				: undefined;
	const short = (row: WindowUsage) =>
		source === "openrouter" ? (row === rows[0] ? name : "") : radius ? name : source === "xai" ? "Grok" : label(row);
	const details = rows.map(
		(row) =>
			`${label(row)} · ${amount(row) ?? `${percent(row)}% ${t("used")}`}${radius || row.period === "budget" ? ` · ${money(row.used)} / ${money(row.limit)}` : ""}${row.reset ? ` · ${t("resets")} ${when(row.reset)}` : ""}`,
	);
	// Newer figures couldn't be read for a while: say how old these are.
	if (at !== null && Date.now() - at > 2 * FRESH_MS) details.push(`${t("asOf")} ${when(at)}`);
	return (
		<span className="rfu-compact" data-keep-cost={source === "openrouter" || undefined}>
			<button
				className="rfu-meters"
				type="button"
				aria-label={`${name}: ${details.join("; ")}`}
				aria-expanded={open}
				onClick={() => setOpen(!open)}
				onBlur={() => setOpen(false)}
				onKeyDown={(event) => {
					if (event.key === "Escape") setOpen(false);
				}}
			>
				{rows.map((row) => (
					<span className="rfu-meter" key={row.period}>
						{short(row)}
						{amount(row) ?? (
							<span className="rfu-track">
								<span
									className="rfu-fill"
									data-high={percent(row) >= 90}
									style={{ width: `${percent(row)}%` }}
								/>
								<strong>{percent(row)}%</strong>
							</span>
						)}
					</span>
				))}
			</button>
			<span className="rfu-detail" data-open={open} aria-hidden="true">
				<strong>{name}</strong>
				{details.map((detail) => (
					<span key={detail}>{detail}</span>
				))}
			</span>
		</span>
	);
}
