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
import { useEffect, useState } from "react";
import { messages } from "./messages.ts";
import { percent, type SubscriptionType, subscriptionType } from "./readings.ts";
import { Usage, UsageEnabled, type WindowUsage } from "./usage.ts";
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
		<ThreadUsage session={where.session} conversation={where.conversation} />
	) : null;
}

function ThreadUsage({ session, conversation }: Thread) {
	const choice = useHeld(ConversationChoice, { session, conversation }, ["model"]);
	const listed = useThings(session, { kind: ModelProvider });
	const provider = choice.kind === "ready" ? choice.held.data.model?.provider : undefined;
	if (!provider || listed.kind !== "ready") return null;
	const kind = listed.rows.find((row) => idOf(ModelProvider, row) === provider)?.kind;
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
	const [rows, setRows] = useState<WindowUsage[]>();
	const { t } = useMessages(messages);
	const { session, conversation, provider } =
		props.source !== "radius" ? props : { session: undefined, conversation: undefined, provider: undefined };
	useEffect(() => {
		if (!read) return;
		let disposed = false;
		let pending = false;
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
			const found = result.kind === "done" ? result.value : [];
			setRows(found);
			const now = Date.now();
			const next = Math.min(
				180000,
				...found.map((row) => (row.reset === null ? 180000 : Math.max(1000, row.reset - now + 500))),
			);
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
	if (hold.kind === "unavailable") return null;
	if (!rows?.length || hold.kind !== "ready")
		return (
			<span className="rfu-usage-note">{!rows && hold.kind !== "failed" ? t("loading") : t("unavailable")}</span>
		);
	return props.source === "radius" && props.home ? (
		<Allowance row={rows[0]} />
	) : (
		<Compact rows={rows} source={props.source} />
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

function Compact({ rows, source }: { rows: WindowUsage[]; source: Source["source"] }) {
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
