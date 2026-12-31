import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, ids, openPage, owner, PHONE, person, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { Usage } from "../usage.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const toggle = "[data-rfu-switch]";

async function copyFixture(t: TestContext) {
	// Load the plugin separately from the host's node_modules, as in a real installation.
	const fixture = await mkdtemp(join(tmpdir(), "reframe-test-"));
	t.after(() => rm(fixture, { recursive: true, force: true }));
	const source = join(fixture, "reframe");
	await cp(root, source, {
		recursive: true,
		filter: (path) => !["node_modules", ".git"].includes(basename(path)),
	});
	return source;
}
it("respects standalone opt-in, owner admission and native footer layout", async (t) => {
	const source = await copyFixture(t);
	const page = await openPage({ plugins: [source], viewport: DESKTOP, as: owner }, context);
	const { browser, server } = page;
	try {
		await page.open("/?modal=pi.chrome.me/preferences");
		await browser.settled(toggle);
		await browser.click(toggle);
		// This isolated Pi has no sign-in. Simulate the Home target, but make no provider requests.
		await browser.evaluate(`(() => {
			const section = document.createElement("section");
			section.setAttribute("data-home-radius","");
			section.append(document.createElement("p"));
			document.body.append(section);
		})()`);
		await browser.wait('!!document.querySelector("[data-rfu-home]")');
		await server.host.root(
			async (ctx) => {
				const usage = await ctx.get(Usage, {});
				assert.deepEqual(await usage.radius({}, ctx), { rows: [], at: null });
			},
			context,
			{ principal: page.as },
		);
		assert.equal(await browser.text("[data-rfu-home]"), "", "nothing to show leaves the space empty");
		// Mirror Pi's footer: plugin entries are display:contents, followed by pickers and figures.
		const layout = await browser.evaluate(`(() => {
			const footer = document.createElement("div");
			footer.setAttribute("data-composer-footer", "");
			footer.style.cssText = "display:flex;flex-wrap:wrap;width:620px;gap:8px;position:fixed;left:0;top:0;--composer-hang:16px";
			footer.innerHTML = '<span><span class="rfu-compact"></span></span>' +
				'<div>Model</div>' +
				'<div><div data-composer-figures>' +
				'<button data-figure="context">Context</button><button data-figure="cache">Cache</button>' +
				'<button data-figure="cost">$6.51</button></div></div>';
			footer.firstChild.style.display = "contents";
			footer.querySelector(".rfu-compact").style.width = "160px";
			footer.children[1].style.width = "120px";
			footer.lastChild.style.cssText = "display:flex;justify-content:flex-end;margin-inline-start:auto";
			document.body.append(footer);
			const box = selector => footer.querySelector(selector).getBoundingClientRect();
			const last = () => Math.abs(footer.getBoundingClientRect().right - box(".rfu-compact").right) < 1;
			const right = last() && box('[data-figure="cache"]').right <= box(".rfu-compact").left;
			const hidden = box('[data-figure="cost"]').width === 0;
			const retained = ["context","cache"].every(k => box('[data-figure="' + k + '"]').width > 0);
			footer.style.width = "240px";
			const wrapped = last() && box(".rfu-compact").top > footer.getBoundingClientRect().top;
			footer.querySelector(".rfu-compact").remove();
			const restored = box('[data-figure="cost"]').width > 0;
			footer.remove();
			return {right, hidden, retained, wrapped, restored};
		})()`);
		assert.deepEqual(layout, { right: true, hidden: true, retained: true, wrapped: true, restored: true });
		const other = await person(server, { name: "Other" }, context);
		await assert.rejects(server.host.root(async (ctx) => ctx.get(Usage, {}), context, { principal: other }));
		await browser.click(toggle);
		await browser.wait('!document.querySelector("[data-rfu-home]")');
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});

it("ends the meter with the input field in Pi's real composer", async (t) => {
	const source = await copyFixture(t);
	const page = await openPage({ plugins: [source], viewport: PHONE, as: owner }, context);
	const { browser, server } = page;
	try {
		const store = await thingsStore(server.host, context);
		const session = await store.makeWorkspace(
			{
				workspace: store.pi,
				kind: SessionWorkspace.name,
				name: "Meter",
				input: {},
				by: { kind: "plugin", plugin: ids.plugin("test.maker") },
			},
			context,
		);
		await page.open(`/w/${store.pi}/${session}?app=pi.coding.app`);
		await browser.settled("[data-composer-footer]");
		// No provider is signed in: put the meter's markup where Pi renders footer contributions,
		// again after a resize, which may draw the footer anew.
		const place = () =>
			browser.evaluate(`(() => {
			if (document.querySelector("[data-composer-footer] .rfu-track")) return;
			const entry = document.createElement("span");
			entry.style.display = "contents";
			entry.innerHTML = '<span class="rfu-compact"><button class="rfu-meters">' +
				["5h", "Week"].map(x => '<span class="rfu-meter">' + x + '<span class="rfu-track"><span class="rfu-fill" style="width:14%"></span></span></span>').join("") +
				'</button></span>';
			document.querySelector("[data-composer-footer]").prepend(entry);
		})()`);
		// How far the last bar stands inside the field's right edge; negative is past it.
		const inside = async () => {
			await browser.settled("[data-composer-footer]");
			await place();
			return browser.evaluate<number>(`(() => {
				const right = (s) => [...document.querySelectorAll(s)].at(-1).getBoundingClientRect().right;
				return right("[data-composer-field]") - right("[data-composer-footer] .rfu-track");
			})()`);
		};
		const flush = async (where: string) => {
			const gap = await inside();
			assert.ok(Math.abs(gap) < 1, `${where}: ${gap}px inside the field`);
		};
		await flush("phone");
		await browser.size({ ...PHONE, width: 320 });
		await flush("small phone");
		if (process.env.USAGE_SHOTS) {
			await browser.size(PHONE);
			await inside();
			await browser.screenshot(join(process.env.USAGE_SHOTS, "phone.png"));
		}
		await browser.size(DESKTOP);
		assert.ok((await inside()) >= 0, "desktop: past the field");
		// Themes may keep the field on its column in a wide view too.
		await browser.evaluate(
			'document.querySelector("[data-composer-footer]").parentElement.style.setProperty("--transcript-composer-hang", "0")',
		);
		await flush("desktop without the hang");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
