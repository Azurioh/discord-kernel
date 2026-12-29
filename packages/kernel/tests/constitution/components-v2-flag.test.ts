import { readdirSync, readFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";

const SRC = join(__dirname, "..", "..", "src");

/** The one source file allowed to set the Components V2 flag (FR-007). */
const RENDER_VIEW = ["discord", "view", "render-view.ts"].join(sep);

/** Every source file under `src` naming `IsComponentsV2`, relative to `src`. */
function filesNamingTheFlag(): string[] {
	return readdirSync(SRC, { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".ts"))
		.filter((file) => readFileSync(join(SRC, file), "utf8").includes("IsComponentsV2"))
		.sort();
}

describe("the Components V2 flag (FR-007)", () => {
	it("is named by render-view.ts only", () => {
		expect(filesNamingTheFlag().filter((file) => file !== RENDER_VIEW)).toEqual([]);
	});

	it("is still named by render-view.ts, so the scan reads the sources", () => {
		expect(filesNamingTheFlag()).toContain(RENDER_VIEW);
	});
});
