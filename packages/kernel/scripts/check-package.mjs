import { execFileSync, spawnSync } from "node:child_process";
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	statSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const ROOT = join(import.meta.dirname, "..");
const MANIFEST_FILE = "package.json";
const NODE_TYPES = "@types/node";
const ESM_FIXTURE = "consumer.ts";
const CJS_FIXTURE = "consumer.cts";
const RELEASED_FIXTURE = "consumer-built-with-3.0.0.d.ts";
// TypeScript emitted this against 3.0.0 from inferred settings and error values.
const RELEASED_DECLARATION = `import errors from "@azurioh/discord-kernel/errors";
import settings from "@azurioh/discord-kernel/settings";
export declare const store: settings.SettingsStore;
export declare const error: errors.NotFoundError;
`;
const RUNTIME_FIXTURE = "load.mjs";
const COMPILER_CONFIG = "tsconfig.json";
const MODES = [
	{ label: "NodeNext ESM", module: "NodeNext", moduleResolution: "NodeNext", file: ESM_FIXTURE },
	{
		label: "NodeNext CommonJS",
		module: "NodeNext",
		moduleResolution: "NodeNext",
		file: CJS_FIXTURE,
	},
	{ label: "Bundler", module: "ESNext", moduleResolution: "Bundler", file: ESM_FIXTURE },
];

function installTarball({ app, name }) {
	const tarball = join(app, "kernel.tgz");
	execFileSync("pnpm", ["pack", "--out", tarball], {
		cwd: ROOT,
		stdio: ["ignore", "pipe", "inherit"],
	});
	const destination = join(app, "node_modules", name);
	mkdirSync(destination, { recursive: true });
	execFileSync("tar", ["-xzf", tarball, "--strip-components=1", "-C", destination], {
		stdio: "inherit",
	});
	process.stdout.write(`Packed ${name} (${statSync(tarball).size} bytes)\n`);
	return JSON.parse(readFileSync(join(destination, MANIFEST_FILE), "utf8"));
}

function linkDependencies({ app, manifest }) {
	// Link installed packages so the consumer uses their actual runtime and declaration files.
	const dependencies = new Set([
		...Object.keys(manifest.dependencies),
		...Object.keys(manifest.peerDependencies),
		NODE_TYPES,
	]);
	for (const name of dependencies) {
		const destination = join(app, "node_modules", name);
		mkdirSync(dirname(destination), { recursive: true });
		symlinkSync(join(ROOT, "node_modules", name), destination);
	}
}

function typeFixture({ name, subpaths }) {
	const imports = subpaths.map((id, index) => `import * as m${index} from "${id}";`);
	const modules = subpaths.map((_, index) => `m${index}`);
	return `${imports.join("\n")}
import type { Message } from "discord.js";
import errors from "${name}/errors";
import type settings from "${name}/settings";
import type paginator from "${name}/discord/components/paginator";
import attachments, { planMessageAttachments } from "${name}/discord/ui/message-attachments";
import * as attachmentsNamespace from "${name}/discord/ui/message-attachments";

export const modules = [${modules.join(", ")}];
export const invalid: errors.ValidationError = new errors.ValidationError("test");
export type Store = settings.SettingsStore;
export type Pages = paginator.PaginatorOptions<string>;
type IsAny<T> = 0 extends 1 & T ? true : false;
export const defaultIsAny: IsAny<typeof attachments> = false;
export const defaultMethodIsAny: IsAny<typeof attachments.planMessageAttachments> = false;
export const defaultMatchesNamed: typeof planMessageAttachments = attachments.planMessageAttachments;
export const namespaceMatchesDefault: Omit<typeof attachmentsNamespace, "default"> = attachments;
export const namedMatchesDefault: typeof attachments.planMessageAttachments = planMessageAttachments;
// @ts-expect-error The CommonJS exports object has no such named export.
export const missingExport = attachments.missingExport;
export const plan = (message: Message) =>
	planMessageAttachments([...message.attachments.values()], []);
export const planViaDefault = (message: Message) =>
	attachments.planMessageAttachments([...message.attachments.values()], []);
`;
}

function runtimeFixture(subpaths) {
	return `import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
// Node can add interop markers to a CommonJS namespace.
const markers = new Set(["default", "__esModule", "module.exports"]);
const namesOf = (namespace) => Object.keys(namespace).filter((name) => !markers.has(name)).sort();

for (const id of ${JSON.stringify(subpaths)}) {
	const esm = await import(id);
	const cjs = require(id);
	const names = namesOf(cjs);
	assert.deepEqual(namesOf(esm), names, \`\${id}: import and require expose different names\`);
	for (const name of names) {
		assert.strictEqual(esm[name], cjs[name], \`\${id}: export "\${name}" differs\`);
	}
	assert.strictEqual(esm.default, cjs, \`\${id}: default import differs from require\`);
}
`;
}

function checkTypes(app) {
	const tsc = createRequire(join(ROOT, MANIFEST_FILE)).resolve("typescript/bin/tsc");
	let passed = true;
	for (const { label, module, moduleResolution, file } of MODES) {
		const compilerOptions = {
			target: "ES2022",
			module,
			moduleResolution,
			strict: true,
			noEmit: true,
			types: ["node"],
			skipLibCheck: false,
		};
		writeFileSync(
			join(app, COMPILER_CONFIG),
			JSON.stringify({ compilerOptions, files: [file, RELEASED_FIXTURE] }),
		);
		process.stdout.write(`Checking ${label} declarations\n`);
		const result = spawnSync(process.execPath, [tsc, "-p", COMPILER_CONFIG], {
			cwd: app,
			stdio: "inherit",
		});
		if (result.error) {
			throw result.error;
		}
		if (result.status !== 0) {
			passed = false;
		}
	}
	return passed;
}

const { name } = JSON.parse(readFileSync(join(ROOT, MANIFEST_FILE), "utf8"));
const app = mkdtempSync(join(tmpdir(), "kernel-consumer-"));
try {
	const manifest = installTarball({ app, name });
	const subpaths = Object.keys(manifest.exports)
		.filter((key) => key !== "./package.json")
		.map((key) => manifest.name + key.slice(1));
	linkDependencies({ app, manifest });
	const source = typeFixture({ name: manifest.name, subpaths });
	writeFileSync(join(app, MANIFEST_FILE), '{ "type": "module" }\n');
	writeFileSync(join(app, ESM_FIXTURE), source);
	writeFileSync(join(app, CJS_FIXTURE), source);
	writeFileSync(join(app, RELEASED_FIXTURE), RELEASED_DECLARATION);
	writeFileSync(join(app, RUNTIME_FIXTURE), runtimeFixture(subpaths));

	const passed = checkTypes(app);
	execFileSync(process.execPath, [RUNTIME_FIXTURE], { cwd: app, stdio: "inherit" });
	process.stdout.write(`Compared runtime exports from ${subpaths.length} subpaths\n`);
	if (!passed) {
		process.exitCode = 1;
	}
} finally {
	rmSync(app, { recursive: true, force: true });
}
