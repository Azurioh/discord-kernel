import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");

interface ExportTarget {
	readonly types: { readonly import: string; readonly default: string };
	readonly import: string;
	readonly default: string;
}

/** The four targets of a subpath, all built from `src/<path>.ts`. */
function targetsOf(path: string): ExportTarget {
	return {
		types: { import: `./dist/esm/${path}.d.ts`, default: `./dist/${path}.d.ts` },
		import: `./dist/esm/${path}.js`,
		default: `./dist/${path}.js`,
	};
}

const packageExports: Readonly<Record<string, string | ExportTarget>> = JSON.parse(
	readFileSync(join(ROOT, "package.json"), "utf8"),
).exports;

describe("package exports", () => {
	it("publishes no wildcard subpath", () => {
		expect(Object.keys(packageExports).filter((key) => key.includes("*"))).toEqual([]);
	});

	it("points every subpath at the four targets of one existing source", () => {
		for (const [key, target] of Object.entries(packageExports)) {
			if (key === "./package.json") {
				expect(target).toBe("./package.json");
				continue;
			}
			if (typeof target === "string") {
				expect(target, key).toBeTypeOf("object");
				continue;
			}
			const path = target.default.replace(/^\.\/dist\/(.+)\.js$/, "$1");
			expect(target, key).toEqual(targetsOf(path));
			expect(Object.keys(target), key).toEqual(["types", "import", "default"]);
			expect(Object.keys(target.types), key).toEqual(["import", "default"]);
			expect(existsSync(join(ROOT, `src/${path}.ts`)), key).toBe(true);
		}
	});

	it("exposes the settings feature through its two entry points only", () => {
		const settingsKeys = Object.keys(packageExports).filter((key) => key.startsWith("./settings"));

		expect(settingsKeys.sort()).toEqual(["./settings", "./settings/testing"]);
		expect(packageExports["./settings"]).toEqual(targetsOf("settings/index"));
		expect(packageExports["./settings/testing"]).toEqual(targetsOf("settings/testing/index"));
	});
});

describe("bot building blocks remain public (T030 m, FR-007)", () => {
	it.each([
		"bot/bot-errors",
		"bot/bot-lifecycle-options",
		"bot/lifecycle-step",
		"bot/lifecycle",
		"bot/lifecycle-dispatcher",
		"bot/module-status",
		"bot/process-like",
		"bot/stop-report",
		"bot/in-memory-process",
		"bot/process-handlers",
		"discord/module-availability",
		"discord/in-memory-module-availability",
		"discord/settings/module-unavailable-view",
		"discord/settings/module-disabled-view",
		"discord/command/send-view",

		"bot/assemble-modules",
		"bot/create-bot",
		"module/module-context",
		"module/module",
		"clock",
		"logger",
		"i18n/catalog",
		"i18n/translator",
		"i18n/locale",
		"discord/i18n",
		"discord/default-presenter",
		"discord/command/router",
		"discord/command/autocomplete-dispatcher",
		"discord/command/command-deploy-rest",
		"discord/command/in-memory-deploy-rest",
		"discord/components/component-router",
		"discord/events/event-router",
		"discord/interaction/interaction-router",
		"discord/interaction/prompt-modal",
		"discord/interaction/prompt-modal-errors",
		"discord/settings/discord-guild-directory",
		"discord/settings/guild-locale-resolver",
	])("keeps ./%s importable at its own entry point", (subpath) => {
		expect(packageExports[`./${subpath}`]).toEqual(targetsOf(subpath));
	});

	it("keeps settings composition and its contract suite on the two settings entry points", () => {
		const settings = readFileSync(join(ROOT, "src/settings/index.ts"), "utf8");
		for (const symbol of [
			"createSettingsRegistry",
			"createSettingsService",
			"createModuleGate",
			"createInProcessNotifier",
			"SETTINGS_CATALOG",
		]) {
			expect(settings).toContain(symbol);
		}
		expect(readFileSync(join(ROOT, "src/settings/testing/index.ts"), "utf8")).toContain(
			"runSettingsStoreContract",
		);
	});
});
