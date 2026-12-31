// The whole way: a real Anthropic provider with a fake sign-in, two threads, a page, and a network that never leaves.
import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, openPage, owner, PHONE, ROOT_CONVERSATION, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Usage } from "../usage.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const URL_ = "https://api.anthropic.com/api/oauth/usage";

it("shares one Claude reading between threads and shows nothing while there is none", async (t) => {
	const fixture = await mkdtemp(join(tmpdir(), "usage-test-"));
	t.after(() => rm(fixture, { recursive: true, force: true }));
	const source = join(fixture, "usage");
	await cp(root, source, { recursive: true, filter: (path) => !["node_modules", ".git"].includes(basename(path)) });
	const real = globalThis.fetch;
	let asked = 0;
	let status = 429;
	t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
		const url = input instanceof Request ? input.url : String(input);
		if (["127.0.0.1", "localhost", "[::1]"].includes(new URL(url).hostname)) return real(input, init);
		if (url !== URL_) throw new TypeError(`a test asked for ${url}`);
		asked++;
		assert.equal(new Headers(init?.headers).get("authorization"), "Bearer sk-ant-oat01-fake");
		const window = (utilization: number) => ({
			utilization,
			resets_at: new Date(Date.now() + 7_200_000).toISOString(),
		});
		return status === 200
			? Response.json({ five_hour: window(41), seven_day: window(88) })
			: new Response("", { status });
	});
	const page = await openPage({ plugins: [source], viewport: PHONE, as: owner }, context);
	const { browser, server } = page;
	const signIn = (name: string) =>
		server.host.root(async (ctx) => {
			const Kind = builtInKindOf("anthropic");
			assert.ok(Kind);
			await until((await ctx.get(OneThing, { kind: FileVaultKind.name })).thing, (id) => id !== "", ctx);
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: page.as.person } as const;
			const credential = {
				type: "oauth" as const,
				access: "sk-ant-oat01-fake",
				refresh: "fake",
				expires: Date.now() + 86_400_000,
			};
			const signIns = await ctx.get(CredentialSignIns, { person: page.as.person });
			const attempt = await signIns.hold({ flow: flowOf(Kind), credential }, ctx);
			const workspace = await things.pi({}, ctx);
			return (await makeThing(things, Kind, { workspace, name, input: { attempt }, by }, ctx)).thing;
		}, context);
	try {
		const refused = await signIn("Refused");
		const store = await thingsStore(server.host, context);
		const thread = (name: string, provider: typeof refused) =>
			store.makeWorkspace(
				{
					workspace: store.pi,
					kind: SessionWorkspace.name,
					name,
					input: { model: { provider, model: ids.model("claude-sonnet-5"), thinking: "high" } },
					by: { kind: "plugin", plugin: ids.plugin("test.maker") },
				},
				context,
			);
		const read = (session: Awaited<ReturnType<typeof thread>>, provider: typeof refused) =>
			server.host.root(
				async (ctx) =>
					(await ctx.get(Usage, {})).subscription(
						{ session: ids.session(session), conversation: ROOT_CONVERSATION, provider },
						ctx,
					),
				context,
				{ principal: page.as },
			);
		const first = await thread("First", refused);
		assert.deepEqual((await read(first, refused)).rows, [], "off: nothing is read");
		assert.equal(asked, 0);
		await page.open("/?modal=pi.chrome.me/preferences");
		await browser.settled("[data-rfu-switch]");
		await browser.click("[data-rfu-switch]");
		await browser.wait('document.querySelector("[data-rfu-switch]")?.getAttribute("aria-checked") !== "false"');

		// Refused: the footer stays as Pi draws it, without a word.
		await page.open(`/w/${store.pi}/${first}?app=pi.coding.app`);
		await browser.settled("[data-composer-footer]");
		assert.deepEqual((await read(first, refused)).rows, []);
		assert.equal(asked, 1);
		assert.equal(await browser.evaluate('!!document.querySelector("[class^=rfu]")'), false);
		assert.doesNotMatch(await browser.text("[data-composer-footer]"), /quota|unavailable|checking/i);

		// Another account answers: both its threads and the page share one request.
		status = 200;
		const good = await signIn("Good");
		const [second, third] = [await thread("Second", good), await thread("Third", good)];
		await Promise.all([read(second, good), read(third, good)]);
		assert.equal(asked, 2);
		await page.open(`/w/${store.pi}/${third}?app=pi.coding.app`);
		await browser.wait('document.querySelectorAll("[data-composer-footer] .rfu-track").length === 2');
		assert.equal(await browser.text("[data-composer-footer] .rfu-meters"), "5hWeek");
		assert.match(
			await browser.evaluate(
				'document.querySelector("[data-composer-footer] .rfu-meters").getAttribute("aria-label")',
			),
			/41% used.*88% used/,
		);
		assert.equal(asked, 2);
		if (process.env.USAGE_SHOTS) await browser.screenshot(join(process.env.USAGE_SHOTS, "claude.png"));
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
