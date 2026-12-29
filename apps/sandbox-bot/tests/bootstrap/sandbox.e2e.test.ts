import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Bot } from "@azurioh/discord-kernel/bot/create-bot";
import { AutocompleteDispatcher } from "@azurioh/discord-kernel/discord/command/autocomplete-dispatcher";
import {
	KERNEL_SETTINGS_ID,
	kernelSettings,
	type SettingsStore,
} from "@azurioh/discord-kernel/settings";
import { ChannelType, Events, type Guild, MessageFlags } from "discord.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSandbox } from "@/bootstrap/create-sandbox";
import type { SandboxConfig } from "@/config";
import { VIEW_DEMO_BUTTON_ID } from "@/modules/demo/commands/view-demo/message/message.constant";
import { demoSettings } from "@/modules/demo/settings/demo.settings";
import { createPinoLogger } from "@/shared/logging/pino-logger";
import { createSqliteSettingsStore } from "@/shared/settings/sqlite/sqlite-settings-store";

/**
 * End to end through the real composition root: SQLite store, settings
 * service, module gate, locale resolver and command router, with only the
 * Discord interaction faked. Checks the spec's acceptance scenarios S15
 * (a disabled module answers "disabled" on that guild only), S16 (turning it
 * back on), S17 (reply language order), S18 (a command needing a required
 * setting is blocked until it is set), S11 (settings stored under an older
 * declaration version are migrated on read), S9 (suggestions through the
 * sandbox's service and `/config set` autocomplete), S10 (a strict field
 * refuses a value its search does not know) and that /server stays reachable.
 */

const GUILD = "100000000000000001";
const OTHER_GUILD = "100000000000000002";
const ADMIN = "200000000000000001";
const LOG_CHANNEL = "300000000000000001";

const records: string[] = [];
const logger = createPinoLogger("test", { write: (line) => records.push(line) });

interface Sent {
	readonly description: string | undefined;
	readonly title: string | undefined;
	/** Each embed field as `name: value`. */
	readonly fields: readonly string[];
}

/** A chat-input interaction as the router reads it; records what the bot sends. */
function slash(params: {
	name: string;
	/** The subcommand the member picked, for a command that has them. */
	subcommand?: string;
	ephemeral?: boolean;
	guildId: string | null;
	locale?: string;
	guildLocale?: string | null;
	/** Whether the member holds Manage Server; every permission when omitted. */
	manageGuild?: boolean;
	/** The channel `client.channels.fetch` resolves to. */
	channel?: unknown;
}) {
	const sent: Sent[] = [];
	const record = async (payload: {
		embeds?: {
			data: {
				description?: string;
				title?: string;
				fields?: { name: string; value: string }[];
			};
		}[];
	}) => {
		for (const embed of payload.embeds ?? []) {
			const { description, title, fields = [] } = embed.data;
			sent.push({
				description,
				title,
				fields: fields.map(({ name, value }) => `${name}: ${value}`),
			});
		}
	};
	const manageGuild = params.manageGuild ?? true;
	const interaction = {
		commandName: params.name,
		commandType: 1,
		guildId: params.guildId,
		inGuild: () => params.guildId !== null,
		locale: params.locale ?? "en-US",
		guildLocale: params.guildLocale ?? null,
		user: { id: ADMIN },
		member: { permissions: { has: () => true } },
		memberPermissions: { has: () => manageGuild, missing: () => [] },
		deferred: false,
		replied: false,
		client: { ws: { ping: 42 }, channels: { fetch: async () => params.channel ?? null } },
		options: {
			getSubcommand: () => params.subcommand ?? null,
			getSubcommandGroup: () => null,
			getBoolean: () => params.ephemeral ?? null,
			get: () => null,
			data: [],
		},
		isChatInputCommand: () => true,
		isContextMenuCommand: () => false,
		isAutocomplete: () => false,
		isMessageComponent: () => false,
		isButton: () => false,
		isAnySelectMenu: () => false,
		isModalSubmit: () => false,
		reply: vi.fn(async (payload) => {
			interaction.replied = true;
			await record(payload);
		}),
		deferReply: vi.fn(async () => {
			interaction.deferred = true;
		}),
		editReply: vi.fn(record),
		followUp: vi.fn(record),
	};
	return { interaction, sent };
}

/** Await gateway listeners without opening a Discord connection. */
async function dispatch(params: { bot: Bot; event: string; value: unknown }): Promise<void> {
	for (const listener of params.bot.client.rawListeners(params.event)) {
		await Reflect.apply(listener, params.bot.client, [params.value]);
	}
}

describe("sandbox, end to end", () => {
	let directory: string;
	let sandbox: Bot;
	let config: SandboxConfig;
	/** A second connection to the sandbox's SQLite file, as another process would open it. */
	let sqlite: SettingsStore;

	beforeEach(async () => {
		records.length = 0;
		directory = mkdtempSync(join(tmpdir(), "sandbox-e2e-"));
		config = {
			token: "token",
			clientId: "client",
			devGuildId: GUILD,
			settingsStore: { adapter: "sqlite", file: join(directory, "settings.sqlite") },
		};
		sandbox = createSandbox(config, logger);
		vi.spyOn(sandbox.client, "login").mockResolvedValue("fake-login");
		Object.defineProperty(sandbox.client, "user", {
			value: { tag: "sandbox#0001" },
			configurable: true,
		});
		const starting = sandbox.start(config.token);
		await vi.waitFor(() => expect(sandbox.client.login).toHaveBeenCalledOnce());
		await dispatch({ bot: sandbox, event: Events.ClientReady, value: sandbox.client });
		expect(records.filter((line) => line.includes('"msg":"Sandbox bot is ready"'))).toHaveLength(0);
		await starting;
		sqlite = createSqliteSettingsStore(join(directory, "settings.sqlite"));
	});

	afterEach(async () => {
		await sandbox.stop();
		vi.restoreAllMocks();
		rmSync(directory, { recursive: true, force: true });
	});

	it("leaves readiness logging to the entry point after startup", () => {
		const ready = records.filter((line) => line.includes('"msg":"Sandbox bot is ready"'));
		expect(ready).toHaveLength(0);
		expect(sandbox.state).toBe("running");
	});

	/** Write the guild's kernel settings straight into the store the sandbox reads. */
	async function storeKernel(guildId: string, values: Record<string, unknown>) {
		await storeRaw({ guildId, moduleId: KERNEL_SETTINGS_ID, version: 1, values });
	}

	/** Write a record straight into the SQLite file the sandbox reads, bypassing the service. */
	async function storeRaw(params: {
		guildId: string;
		moduleId: string;
		version: number;
		values: Record<string, unknown>;
	}) {
		const { guildId, moduleId, version, values } = params;
		const current = await sqlite.read(guildId, moduleId);
		await sqlite.write(
			{
				guildId,
				moduleId,
				version,
				revision: (current?.revision ?? 0) + 1,
				values,
				updatedAt: "2026-01-01T00:00:00.000Z",
				updatedBy: ADMIN,
			},
			{ expectedRevision: current?.revision ?? null },
		);
	}

	async function run(params: Parameters<typeof slash>[0]) {
		const { interaction, sent } = slash(params);
		await dispatch({ bot: sandbox, event: Events.InteractionCreate, value: interaction });
		return { sent, interaction };
	}

	it("runs /ping on a guild that never toggled anything (modules start enabled)", async () => {
		const { sent } = await run({ name: "ping", guildId: GUILD });

		expect(sent.map(({ description }) => description).join()).toMatch(/Pong/);
	});

	it.each([
		{ ephemeral: undefined, flags: [MessageFlags.IsComponentsV2] },
		{ ephemeral: false, flags: [MessageFlags.IsComponentsV2] },
		{ ephemeral: true, flags: [MessageFlags.IsComponentsV2, MessageFlags.Ephemeral] },
	])(
		"uses flags $flags for /view-demo message with ephemeral=$ephemeral",
		async ({ ephemeral, flags }) => {
			const { interaction } = await run({
				name: "view-demo",
				subcommand: "message",
				guildId: GUILD,
				ephemeral,
			});

			expect(interaction.reply).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ flags }));
			expect(interaction.deferReply).not.toHaveBeenCalled();
		},
	);

	it("answers the persistent view demo button privately in the guild's language", async () => {
		await storeKernel(GUILD, { locale: "fr" });
		const button = {
			...slash({ name: "view-demo", guildId: GUILD, locale: "de" }).interaction,
			customId: VIEW_DEMO_BUTTON_ID,
			isChatInputCommand: () => false,
			isMessageComponent: () => true,
			isButton: () => true,
		};

		await dispatch({ bot: sandbox, event: Events.InteractionCreate, value: button });

		expect(button.reply).toHaveBeenCalledExactlyOnceWith(
			expect.objectContaining({
				content: "Le bouton de la démo fonctionne.",
				flags: [MessageFlags.Ephemeral],
			}),
		);
	});

	it("S15: answers 'disabled' for a disabled module, on that guild only", async () => {
		await storeKernel(GUILD, { modules: { basics: false, demo: true } });

		const off = await run({ name: "ping", guildId: GUILD });
		const other = await run({ name: "ping", guildId: OTHER_GUILD });

		expect(off.sent.map(({ description }) => description).join()).toMatch(
			/disabled on this server/i,
		);
		expect(off.interaction.reply).toHaveBeenCalledWith(
			expect.objectContaining({ flags: expect.anything() }),
		);
		expect(other.sent.map(({ description }) => description).join()).toMatch(/Pong/);
	});

	it("S16: runs the module again once an admin turns it back on, without a restart", async () => {
		const admin = { guildId: GUILD, userId: ADMIN, locale: "en" };
		const kernel = sandbox.settings;
		const declaration = kernelSettings([{ name: "basics" }, { name: "demo" }]);
		await kernel.set(declaration, GUILD, { modules: { basics: false, demo: true } }, admin);
		const off = await run({ name: "ping", guildId: GUILD });

		await kernel.set(declaration, GUILD, { modules: { basics: true, demo: true } }, admin);
		const on = await run({ name: "ping", guildId: GUILD });

		expect(off.sent.map(({ description }) => description).join()).toMatch(
			/disabled on this server/i,
		);
		expect(on.sent.map(({ description }) => description).join()).toMatch(/Pong/);
	});

	it("keeps /server reachable when every module is off", async () => {
		await storeKernel(GUILD, { modules: { basics: false, demo: false } });

		const { sent, interaction } = await run({ name: "server", guildId: GUILD });

		expect(sent.map(({ description }) => description ?? "").join()).not.toMatch(
			/disabled on this server/i,
		);
		expect(interaction.deferReply).toHaveBeenCalled();
	});

	it("S11: migrates demo settings stored under version 1 on the first read", async () => {
		await storeRaw({
			guildId: GUILD,
			moduleId: demoSettings.id,
			version: 1,
			values: { maxWarnings: 7, mode: "strict" },
		});

		const { sent } = await run({ name: "config", subcommand: "show", guildId: GUILD });
		const record = await sqlite.read(GUILD, demoSettings.id);

		expect(sent.flatMap(({ fields }) => fields)).toContain("Warning limit (warnLimit): 7");
		expect(record?.version).toBe(3);
		expect(record?.revision).toBe(2);
		expect(record?.values).toStrictEqual({ warnLimit: 7, mode: "strict" });
		expect(await sandbox.settings.get(demoSettings, GUILD)).toMatchObject({
			warnLimit: 7,
			mode: "strict",
		});
	});

	it("S17: replies in the member's client language when the bot supports it", async () => {
		await storeKernel(GUILD, { modules: { basics: false, demo: true }, locale: "en" });

		const { sent } = await run({ name: "ping", guildId: GUILD, locale: "fr" });

		expect(sent.map(({ description }) => description).join()).toMatch(/désactivé/i);
	});

	it("S17: falls back to the guild's language setting for an unsupported client language", async () => {
		await storeKernel(GUILD, { modules: { basics: false, demo: true }, locale: "fr" });

		const { sent } = await run({
			name: "ping",
			guildId: GUILD,
			locale: "de",
			guildLocale: "en-US",
		});

		expect(sent.map(({ description }) => description).join()).toMatch(/désactivé/i);
	});

	it("S17: then the guild's Discord language, then English", async () => {
		await storeKernel(GUILD, { modules: { basics: false, demo: true } });

		const discordFr = await run({ name: "ping", guildId: GUILD, locale: "de", guildLocale: "fr" });
		const nothing = await run({ name: "ping", guildId: GUILD, locale: "de", guildLocale: "ja" });

		expect(discordFr.sent.map(({ description }) => description).join()).toMatch(/désactivé/i);
		expect(nothing.sent.map(({ description }) => description).join()).toMatch(
			/disabled on this server/i,
		);
	});

	describe("S18: /demo-log needs the demo's required log channel", () => {
		/** A text channel the bot can post in, as `client.channels.fetch` returns it. */
		const logChannel = {
			id: LOG_CHANNEL,
			isSendable: () => true,
			send: vi.fn(async () => undefined),
		};

		/** Let the guild directory see the channel, so `service.set` accepts it. */
		function seedGuild() {
			const channels = new Map([
				[LOG_CHANNEL, { id: LOG_CHANNEL, name: "logs", type: ChannelType.GuildText }],
			]);
			sandbox.client.guilds.cache.set(GUILD, { channels: { cache: channels } } as unknown as Guild);
		}

		const described = (sent: readonly Sent[]) => sent.map(({ description }) => description).join();

		it("is blocked while unset, and only a Manage Server member reads the missing field", async () => {
			const admin = await run({ name: "demo-log", guildId: GUILD, channel: logChannel });
			const member = await run({
				name: "demo-log",
				guildId: GUILD,
				manageGuild: false,
				channel: logChannel,
			});

			expect(described(admin.sent)).toMatch(/not configured on this server/i);
			expect(described(admin.sent)).toMatch(/Missing settings: Log channel\./);
			expect(described(member.sent)).toMatch(/not configured on this server/i);
			expect(described(member.sent)).not.toMatch(/Log channel/);
			expect(logChannel.send).not.toHaveBeenCalled();
		});

		it("names the missing field in the reply language", async () => {
			const { sent } = await run({ name: "demo-log", guildId: GUILD, locale: "fr" });

			expect(described(sent)).toMatch(/Paramètres manquants : Salon de journalisation\./);
		});

		it("passes right after an admin sets the channel, without a restart", async () => {
			seedGuild();
			const blocked = await run({ name: "demo-log", guildId: GUILD, channel: logChannel });

			await sandbox.settings.set(
				demoSettings,
				GUILD,
				{ logChannel: LOG_CHANNEL },
				{ guildId: GUILD, userId: ADMIN, locale: "en" },
			);
			const passed = await run({ name: "demo-log", guildId: GUILD, channel: logChannel });

			expect(described(blocked.sent)).toMatch(/not configured/i);
			expect(described(passed.sent)).toMatch(/Posted a test message in <#300000000000000001>/);
			expect(logChannel.send).toHaveBeenCalledWith(expect.stringMatching(/log channel works/));
		});

		it("leaves /config usable while the module is not configured", async () => {
			const { interaction, sent } = await run({ name: "config", guildId: GUILD });

			expect(described(sent)).not.toMatch(/not configured/i);
			expect(interaction.reply.mock.calls.length + interaction.deferReply.mock.calls.length).toBe(
				1,
			);
		});
	});

	it("S11: carries demo settings of version 2 over to version 3 as they are", async () => {
		await storeRaw({
			guildId: GUILD,
			moduleId: demoSettings.id,
			version: 2,
			values: { warnLimit: 4 },
		});

		expect(await sandbox.settings.get(demoSettings, GUILD)).toMatchObject({ warnLimit: 4 });
		const record = await sqlite.read(GUILD, demoSettings.id);
		expect(record?.version).toBe(3);
		expect(record?.values).toStrictEqual({ warnLimit: 4 });
	});

	describe("S9, S10: searchable demo settings", () => {
		const CTX = { guildId: GUILD, userId: ADMIN, locale: "en" };

		/** An autocomplete request for `/config set`'s value, with `key` already picked. */
		function autocomplete(key: string | null, typed: string) {
			const respond = vi.fn(async () => undefined);
			const interaction = {
				commandName: "config",
				guildId: GUILD,
				locale: "fr",
				guildLocale: null,
				user: { id: ADMIN },
				isAutocomplete: () => true,
				isChatInputCommand: () => false,
				isContextMenuCommand: () => false,
				options: {
					getSubcommandGroup: () => null,
					getSubcommand: () => "set",
					getFocused: (full?: boolean) => (full ? { name: "value", value: typed } : typed),
					getString: (name: string) => (name === "key" ? key : null),
				},
				respond,
			};
			return { interaction, respond };
		}

		it("S9: suggests at most 25 time zones through the sandbox's service, filtered by query", async () => {
			const all = await sandbox.settings.suggest(demoSettings, "timezone", "", {
				...CTX,
				values: {},
			});
			const europe = await sandbox.settings.suggest(demoSettings, "timezone", "paris", {
				...CTX,
				values: {},
			});

			expect(all).toHaveLength(25);
			expect(europe).toStrictEqual([{ name: "Europe · Paris", value: "Europe/Paris" }]);
		});

		it("S9: labels a stored time zone with the search's label", async () => {
			await expect(
				sandbox.settings.label(demoSettings, "timezone", "Asia/Tokyo", CTX),
			).resolves.toBe("Asia · Tokyo");
		});

		it("S9: autocompletes /config set's value with the same suggestions", async () => {
			const { interaction, respond } = autocomplete("timezone", "tok");
			const handle = vi.spyOn(AutocompleteDispatcher.prototype, "handle");

			await dispatch({ bot: sandbox, event: Events.InteractionCreate, value: interaction });

			expect(handle).toHaveBeenCalledOnce();
			const claimed = await handle.mock.results[0]?.value;
			expect(claimed).toBe(true);
			expect(respond).toHaveBeenCalledOnce();
			expect(respond).toHaveBeenCalledWith([{ name: "Asia · Tokyo", value: "Asia/Tokyo" }]);
		});

		it("S10: refuses a time zone the strict search does not know, accepts a known one", async () => {
			await expect(
				sandbox.settings.set(demoSettings, GUILD, { timezone: "Mars/Olympus" }, CTX),
			).rejects.toMatchObject({
				issues: [expect.objectContaining({ field: "timezone", code: "unknownChoice" })],
			});
			await sandbox.settings.set(demoSettings, GUILD, { timezone: "Europe/Paris" }, CTX);

			expect((await sandbox.settings.get(demoSettings, GUILD)).timezone).toBe("Europe/Paris");
		});

		it("accepts any welcome channel name, suggested or not", async () => {
			const suggested = await sandbox.settings.suggest(demoSettings, "welcomeChannelName", "", {
				...CTX,
				values: {},
			});
			await sandbox.settings.set(demoSettings, GUILD, { welcomeChannelName: "town-square" }, CTX);

			expect(suggested.map((choice) => choice.value)).toContain("welcome");
			expect((await sandbox.settings.get(demoSettings, GUILD)).welcomeChannelName).toBe(
				"town-square",
			);
		});
	});
});
