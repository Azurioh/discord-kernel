import { ButtonStyle, ComponentType, SeparatorSpacingSize } from "discord.js";
import { describe, expect, it } from "vitest";
import { createButton } from "@/discord/interaction/button";
import { createStringSelect } from "@/discord/interaction/select-menu";
import { renderView } from "@/discord/view/render-view";
import type { ContainerChild, ContainerNode } from "@/discord/view/view";

/**
 * Each row of contracts/public-api.md "Card block → container child": the
 * container child renders the JSON `createCard` produced for the 2.x block in
 * 2.0.0. Expectations preserve the deleted `tests/discord/ui/card.test.ts`
 * cases and match the JSON from the original builder.
 */

interface State {
	value: number;
}

const STATE: State = { value: 1 };

interface ContainerJson {
	readonly type: ComponentType;
	readonly accent_color?: number;
	readonly components: readonly Record<string, unknown>[];
}

/** The JSON of the one container a V2 view of `container` compiles to. */
function renderContainer(container: ContainerNode<State>, disabled = false): ContainerJson {
	const [json] = renderView<State>(
		{ components: [container] },
		{ state: STATE, disabled },
	).components.map((component) => component.toJSON() as unknown as ContainerJson);
	if (json === undefined) {
		throw new Error("expected the view to compile to one container");
	}
	return json;
}

/** The JSON of each child, rendered inside a container as a 2.x card held its blocks. */
function renderChildren(
	children: readonly (ContainerChild<State> | null)[],
	disabled = false,
): readonly Record<string, unknown>[] {
	return renderContainer({ type: "container", children }, disabled).components;
}

describe("card block → container child", () => {
	it("text → text", () => {
		expect(renderChildren([{ type: "text", content: "Gold" }])).toEqual([
			{ type: ComponentType.TextDisplay, content: "Gold" },
		]);
	});

	it("entry with an action → section with a button accessory", () => {
		const action = createButton<State>({ id: "join", label: "Join" });
		expect(
			renderChildren([
				{ type: "section", texts: ["**Tournament**"], accessory: { button: action } },
			]),
		).toEqual([
			{
				type: ComponentType.Section,
				components: [{ type: ComponentType.TextDisplay, content: "**Tournament**" }],
				accessory: {
					type: ComponentType.Button,
					custom_id: "join",
					style: ButtonStyle.Secondary,
					label: "Join",
					disabled: false,
				},
			},
		]);
	});

	it("entry with a thumbnail → section with a thumbnail accessory", () => {
		const children = renderChildren([
			{
				type: "section",
				texts: ["**Bracket**"],
				accessory: { thumbnail: { url: "attachment://bracket.png" } },
			},
		]);

		expect(children).toEqual([
			{
				type: ComponentType.Section,
				components: [{ type: ComponentType.TextDisplay, content: "**Bracket**" }],
				accessory: {
					type: ComponentType.Thumbnail,
					media: { url: "attachment://bracket.png" },
				},
			},
		]);
	});

	it("entry without an accessory → text with the entry's title and lines", () => {
		const lines = ["Week 3", "8 teams left"];
		const children = renderChildren([{ type: "text", content: `**Season**\n${lines.join("\n")}` }]);

		expect(children).toEqual([
			{ type: ComponentType.TextDisplay, content: "**Season**\nWeek 3\n8 teams left" },
		]);
	});

	it.each([false, true])("controls → buttons and select → select (disabled %s)", (disabled) => {
		const button = createButton<State>({ id: "confirm", label: "Confirm" });
		const menu = createStringSelect({ id: "pick", options: [{ label: "One", value: "1" }] });
		const children: ContainerChild<State>[] = [
			{ type: "buttons", buttons: [button] },
			{ type: "select", menu },
		];

		expect(renderChildren(children, disabled)).toEqual([
			{
				type: ComponentType.ActionRow,
				components: [
					{
						type: ComponentType.Button,
						style: ButtonStyle.Secondary,
						custom_id: "confirm",
						label: "Confirm",
						disabled,
					},
				],
			},
			{
				type: ComponentType.ActionRow,
				components: [
					{
						type: ComponentType.StringSelect,
						custom_id: "pick",
						disabled,
						options: [{ label: "One", value: "1" }],
					},
				],
			},
		]);
	});

	it("separator → separator, spacing and divider carried over", () => {
		expect(renderChildren([{ type: "separator", spacing: "large", divider: false }])).toEqual([
			{ type: ComponentType.Separator, spacing: SeparatorSpacingSize.Large, divider: false },
		]);
	});

	it("gallery → gallery, its images as items", () => {
		const children = renderChildren([
			{
				type: "gallery",
				items: [{ url: "attachment://a.png", description: "A", spoiler: true }],
			},
		]);

		expect(children).toEqual([
			{
				type: ComponentType.MediaGallery,
				items: [{ media: { url: "attachment://a.png" }, description: "A", spoiler: true }],
			},
		]);
	});

	it("skips a null child, at the position it would have occupied", () => {
		const children = renderChildren([
			{ type: "text", content: "Before" },
			null,
			{ type: "text", content: "After" },
		]);

		expect(children.map((component) => component.content)).toEqual(["Before", "After"]);
	});

	it("createCard({ accent, blocks }) → a container carrying the accent colour", () => {
		const json = renderContainer({
			type: "container",
			accent: 0xffd700,
			children: [{ type: "text", content: "Gold" }],
		});

		expect(json).toEqual({
			type: ComponentType.Container,
			accent_color: 0xffd700,
			components: [{ type: ComponentType.TextDisplay, content: "Gold" }],
		});
	});
});
