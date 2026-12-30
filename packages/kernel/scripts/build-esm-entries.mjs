import { globSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const ESM_DIR = join(ROOT, "dist/esm");
const MANIFEST_FILE = "package.json";

// The ESM compiler emits JavaScript so tsc-alias can resolve declaration specifiers.
for (const file of globSync("**/*.{js,js.map}", { cwd: ESM_DIR })) {
	rmSync(join(ESM_DIR, file));
}
writeFileSync(join(ESM_DIR, MANIFEST_FILE), '{ "type": "module" }\n');

const manifest = JSON.parse(readFileSync(join(ROOT, MANIFEST_FILE), "utf8"));
for (const [key, target] of Object.entries(manifest.exports)) {
	if (key === "./package.json") {
		continue;
	}
	const wrapper = join(ROOT, target.import);
	const source = relative(dirname(wrapper), join(ROOT, target.default));
	// Both entry points share the same CommonJS module instance.
	writeFileSync(wrapper, `export * from "${source}";\nexport { default } from "${source}";\n`);
}
