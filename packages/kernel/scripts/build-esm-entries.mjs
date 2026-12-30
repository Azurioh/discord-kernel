import { globSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, posix } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const ESM_DIR = join(ROOT, "dist/esm");
const MANIFEST_FILE = "package.json";

// The ESM compiler emits JavaScript so tsc-alias can resolve declaration specifiers.
for (const file of globSync("**/*.{js,js.map}", { cwd: ESM_DIR })) {
	rmSync(join(ESM_DIR, file));
}
writeFileSync(join(ESM_DIR, MANIFEST_FILE), '{ "type": "module" }\n');

const manifest = JSON.parse(readFileSync(join(ROOT, MANIFEST_FILE), "utf8"));
const entries = new Map();
for (const target of Object.values(manifest.exports)) {
	if (typeof target === "object") {
		entries.set(target.import, target);
	}
}
// Some public paths share an entry file.
for (const target of entries.values()) {
	const wrapper = join(ROOT, target.import);
	const source = posix.relative(posix.dirname(target.import), target.default);
	// Both entry points share the same CommonJS module instance.
	writeFileSync(wrapper, `export * from "${source}";\nexport { default } from "${source}";\n`);

	// Use the ESM named exports for the CommonJS exports object so the default
	// keeps the same dependency types as named imports without including itself.
	const declaration = join(ROOT, target.types.import);
	const self = `./${posix.basename(target.import)}`;
	const defaultExport = `declare const commonJsExports: Omit<typeof import("${self}"), "default">;\nexport default commonJsExports;`;
	const contents = readFileSync(declaration, "utf8");
	writeFileSync(
		declaration,
		contents.replace(
			/(\n\/\/# sourceMappingURL=[^\n]*)?\n?$/,
			(_, sourceMap = "") => `\n${defaultExport}${sourceMap}\n`,
		),
	);
}
