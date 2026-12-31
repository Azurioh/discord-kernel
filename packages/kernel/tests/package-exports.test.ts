import { execFileSync } from "node:child_process";
import {
	copyFileSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const ESM_ENTRY_SCRIPT = "build-esm-entries.mjs";
const NESTED_ENTRY = "discord/ui/message-attachments";
const SIMULATE_WINDOWS_PATHS = `
import { syncBuiltinESMExports } from "node:module";
import path from "node:path";

// On POSIX, the default path object is also path.posix. Preserve the explicit
// POSIX operations before replacing the platform-dependent relative calculation.
path.posix = { ...path.posix };
path.relative = path.win32.relative;
syncBuiltinESMExports();
`;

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
	it("retains the public subpaths and their source locations", () => {
		const publicEntries = Object.fromEntries(
			Object.entries(packageExports).map(([key, target]) => [
				key,
				typeof target === "string" ? target : target.default,
			]),
		);
		expect(publicEntries).toMatchSnapshot();
	});

	it("generates a POSIX specifier for a nested ESM entry", () => {
		const root = mkdtempSync(join(tmpdir(), "kernel-wrapper-"));
		const target = targetsOf(NESTED_ENTRY);
		try {
			const scripts = join(root, "scripts");
			mkdirSync(scripts);
			mkdirSync(join(root, "dist/esm/discord/ui"), { recursive: true });
			copyFileSync(join(ROOT, "scripts", ESM_ENTRY_SCRIPT), join(scripts, ESM_ENTRY_SCRIPT));
			writeFileSync(
				join(root, "package.json"),
				JSON.stringify({ exports: { [`./${NESTED_ENTRY}`]: target, "./alias": target } }),
			);
			const declaration = join(root, target.types.import);
			const source = "export declare const sample: string;";
			const originalMap = {
				version: 3,
				file: "message-attachments.d.ts",
				sourceRoot: "",
				sources: ["../../../../src/discord/ui/message-attachments.ts"],
				names: [],
				mappings: "AAAA",
			};
			writeFileSync(declaration, `${source}\n//# sourceMappingURL=${originalMap.file}.map`);
			writeFileSync(`${declaration}.map`, JSON.stringify(originalMap));

			const preload = join(scripts, "simulate-windows-paths.mjs");
			writeFileSync(preload, SIMULATE_WINDOWS_PATHS);
			execFileSync(process.execPath, [
				"--import",
				pathToFileURL(preload).href,
				join(scripts, ESM_ENTRY_SCRIPT),
			]);
			expect(readFileSync(join(root, target.import), "utf8")).toBe(
				'export * from "../../../discord/ui/message-attachments.js";\n' +
					'export { default } from "../../../discord/ui/message-attachments.js";\n',
			);
			expect(readFileSync(declaration, "utf8")).toBe(
				'export * from "./message-attachments.named.js";\n' +
					'export * as default from "./message-attachments.named.js";\n',
			);
			const named = join(root, "dist/esm/discord/ui/message-attachments.named.d.ts");
			const namedFile = "message-attachments.named.d.ts";
			expect(readFileSync(named, "utf8")).toBe(`${source}\n//# sourceMappingURL=${namedFile}.map`);
			expect(readFileSync(`${named}.map`, "utf8")).toBe(
				JSON.stringify({ ...originalMap, file: namedFile }),
			);
			expect(existsSync(`${declaration}.map`)).toBe(false);
		} finally {
			rmSync(root, { force: true, recursive: true });
		}
	});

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

describe("settings composition and contract suite (T030 m, FR-007)", () => {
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
