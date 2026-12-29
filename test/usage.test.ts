import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { it, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, person, pluginFacet } from "@earendil-works/pi-roam/v1/testing";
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
	await pluginFacet(source, "worker", context);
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
		await browser.wait(
			'document.querySelector("[data-rfu-home] .rfu-usage-note")?.textContent === "Quota unavailable"',
		);
		await server.host.root(
			async (ctx) => {
				const usage = await ctx.get(Usage, {});
				assert.deepEqual(await usage.radius({}, ctx), []);
			},
			context,
			{ principal: page.as },
		);
		// Mirror Pi's footer: plugin entries are display:contents, followed by pickers and figures.
		const layout = await browser.evaluate(`(() => {
			const footer = document.createElement("div");
			footer.setAttribute("data-composer-footer", "");
			footer.style.cssText = "display:flex;flex-wrap:wrap;width:620px;gap:8px;position:fixed;left:0;top:0";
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
