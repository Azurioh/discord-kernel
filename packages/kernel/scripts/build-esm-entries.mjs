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

	// A namespace re-export exposes types as well as values through the default.
	const declaration = join(ROOT, target.types.import);
	const namedPath = target.types.import.replace(/\.d\.ts$/, ".named.d.ts");
	const namedDeclaration = join(ROOT, namedPath);
	const namedFile = posix.basename(namedPath);
	const namedSpecifier = `./${posix.basename(namedPath, ".d.ts")}.js`;
	const contents = readFileSync(declaration, "utf8");
	const map = JSON.parse(readFileSync(`${declaration}.map`, "utf8"));
	// The declarations stay in the same directory, so their source paths and mappings still apply.
	writeFileSync(
		namedDeclaration,
		contents.replace(/^\/\/# sourceMappingURL=[^\r\n]*/m, `//# sourceMappingURL=${namedFile}.map`),
	);
	writeFileSync(`${namedDeclaration}.map`, JSON.stringify({ ...map, file: namedFile }));
	rmSync(`${declaration}.map`);
	writeFileSync(
		declaration,
		`export * from "${namedSpecifier}";\nexport * as default from "${namedSpecifier}";\n`,
	);
}
