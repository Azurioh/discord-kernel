# @azurioh/discord-kernel

## 3.0.0

### Major Changes

- 7c7ef93: Interactive messages, paginators and the settings editor render a `View`, in
  either layout: a paginator's pages, an interactive message's renders and a
  persistent paginator's pages can be Components V2 as well as V1. On idle, the
  collector disables every button and select in both layouts. The renderer
  raises `ViewLayoutSwitchError` before an edit from V2 back to V1 (V1 → V2 is
  allowed). `createCard` is removed: a card is
  now a `container` node. `IsComponentsV2` is set by `renderView` alone.

  ## Breaking change: migration

  | Symbol | Old import | New import |
  |---|---|---|
  | `createCard`, `Card`, `CardDef`, `CardBlock`, `CardImage` | `@azurioh/discord-kernel/discord/ui/card` (subpath removed) | `ContainerNode` replaces the card and its definition, `ContainerChild` replaces `CardBlock`, and `MediaItem` replaces `CardImage`, all at `@azurioh/discord-kernel/discord/view/view`. Render the enclosing view with `renderView` instead of calling `Card.apply`; see the table below |
  | `MAX_CARD_COMPONENTS`, `MAX_CARD_TEXT_CHARACTERS` | `@azurioh/discord-kernel/discord/ui/card` | `MAX_V2_COMPONENTS`, `MAX_V2_TEXT_CHARACTERS` at `@azurioh/discord-kernel/discord/view/view-limits` |
  | `CardEntryAccessory<S>` | `@azurioh/discord-kernel/discord/ui/card` | `SectionNode<S>["accessory"]` at `@azurioh/discord-kernel/discord/view/view`; use a `text` node for entries without an accessory |
  | `CardSelectMenu` | `@azurioh/discord-kernel/discord/ui/card` | `AnySelectMenu` at `@azurioh/discord-kernel/discord/interaction/select-menu` |
  | `InteractiveMessagePayload` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-payload` (subpath removed), `…/interactive-message`, `…/interactive-message/index` | `View` at `@azurioh/discord-kernel/discord/view/view`, also re-exported by both interactive-message entry points. For V1, drop `layout` and replace builder `components` with `rows` of `buttons` or `select` nodes. For V2, put the `container` and any former `controls` as sibling nodes in `components` |
  | `DisabledInteractiveMessageComponents` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector`, `…/interactive-message`, `…/interactive-message/index` | remove the type and the `disabledControls` callback. The collector disables controls on idle. For a custom ended render, pass `disabled: true` to `renderView` |
  | `toMessageEditOptions(payload, attachments, state)` | `@azurioh/discord-kernel/discord/components/interactive-message/message-edit-options` (subpath removed), `…/interactive-message`, `…/interactive-message/index` | `renderView(view, { attachments, previous })` at `@azurioh/discord-kernel/discord/view/render-view`. Keep `previous` for layout checks and include `state` for a stateful view. See the edit examples below |
  | `PaginatorPayload` | `@azurioh/discord-kernel/discord/components/paginator/paginator-view` | `View<PageState>` at `@azurioh/discord-kernel/discord/view/view`, also re-exported by `…/paginator` |
  | `InteractiveView<S>` (`render → InteractiveMessagePayload<S>`, `disabledControls(state)`) | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector` | same import; `render(state)` returns a `View<S>`; drop `disabledControls` |
  | `InteractiveMessageCollectorDeps<S>` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector` | same import; supply the required `layout` (`"v1"` or `"v2"`) of the message already sent. Use `viewLayout(view)` at `@azurioh/discord-kernel/discord/view/view-layout` if you have the original view |
  | `PaginatorRender<T>` (returned an `EmbedBuilder`) | `@azurioh/discord-kernel/discord/components/paginator/paginator-view` | same import; returns a `View<PageState>`: rewrite `embed` as `{ embeds: [embed] }`. The paginator appends its navigation row (V1: after `rows`; V2: a `buttons` node after `components`) |
  | `PersistentPage` (`{ embed; pageCount }`) | `@azurioh/discord-kernel/discord/components/persistent-paginator` | same import; `{ view; pageCount }`: rewrite `embed` as `view: { embeds: [embed] }` |
  | `PersistentPaginator.render(page)` (resolved to `PaginatorPayload`) | `@azurioh/discord-kernel/discord/components/persistent-paginator` | same import; resolves to the rendered message (`RenderedMessage`), ready for `reply` or `editReply` |
  | `SettingsEditorCardChrome.preview` / `extraBlocks` (returned `CardBlock`s) | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor.view` | same import; return container children (`ContainerChild`), per the table below |
  | `SettingsEditorEmbedsChrome.extraRows` (returned `ActionRowBuilder`s) | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor.view` | same import; returns `buttons` / `select` row nodes (`ViewRow`). `disabled` is true only during reset confirmation. On idle the collector disables the returned controls, so rows previously hidden by the callback can stay visible |
  | `SettingsEditorRow` (an `ActionRowBuilder`) | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor.view` | same import; `SettingsEditorRow<S, A>` is a row node typed to the editor state |
  | `createCardEditorView` | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor-card.view` | same import; update the card chrome callbacks as above. The returned `InteractiveView` renders a `View` with a `container` node |

  ### Editing an existing message

  When editing V1 with `previous: "v1"`, omitted `content` clears the message's
  text. The 2.x helper left that text alone. To preserve it while changing
  embeds or controls, copy the existing text into the V1 view.

  ```ts
  import type { Message } from "discord.js"
  import { messageViewLayout, renderView } from "@azurioh/discord-kernel/discord/view/render-view"
  import type { V1View } from "@azurioh/discord-kernel/discord/view/view"

  function renderV1Edit(message: Message, view: V1View) {
    return renderView({ ...view, content: message.content }, {
      attachments: [...message.attachments.values()],
      previous: messageViewLayout(message.flags),
    })
  }
  ```

  Keep passing the previous layout for V2 edits too. A V1 → V2 upgrade clears
  the old text and embeds. Put any text you want to keep into a V2 `text` node.

  For a helper generic over `S`, take `RenderOptions<S>` as an argument so
  TypeScript can check the required state at the call site. Narrow `ephemeral`
  to `false` or leave it out so the result can be used for an edit.

  ```ts
  import {
    renderView,
    type RenderOptions,
    type RenderedMessage,
  } from "@azurioh/discord-kernel/discord/view/render-view"
  import type { View } from "@azurioh/discord-kernel/discord/view/view"

  function renderEdit<S>(
    view: View<S>,
    options: RenderOptions<S> & { ephemeral?: false },
  ): RenderedMessage {
    return renderView<S>(view, options)
  }
  ```

  Build the options where the state type is concrete, for example
  `renderEdit<PageState>(view, { state, attachments, previous })`.

  ### Card block → container child

  | 2.x card block | 3.0 container child |
  |---|---|
  | `{ kind: "text", content }` | `{ type: "text", content }` |
  | `{ kind: "entry", title, lines, action }` | `{ type: "section", texts: [entryText], accessory: { button: action } }` |
  | `{ kind: "entry", title, lines, thumbnail }` | `{ type: "section", texts: [entryText], accessory: { thumbnail: { url: thumbnail } } }` |
  | `{ kind: "entry", title, lines }` (no accessory) | `{ type: "text", content: entryText }` |
  | `{ kind: "controls", buttons }` | `{ type: "buttons", buttons }` |
  | `{ kind: "select", menu }` | `{ type: "select", menu }` |
  | `{ kind: "separator", spacing, divider }` | `{ type: "separator", spacing, divider }` |
  | `{ kind: "gallery", images }` | `{ type: "gallery", items: images }` |
  | `createCard({ accent, blocks })` sent with `layout: "card"` | `{ components: [{ type: "container", accent, children }] }` |

  Build `entryText` with `` [`**${title}**`, ...(lines ?? [])].join("\n") ``.

  On idle, the collector calls `render` again with the last successfully
  delivered state and edits the full view with controls disabled. The edit
  leaves attachments in place. Make `render` safe to repeat and account for
  any dynamic previews that may change. The collector awaits the edit attempt
  before calling `onEnd`.

  For custom final output, retain the interactive handle. On your own timeout,
  before the collector's idle timeout, call `stop()` and edit the message
  explicitly. `stop()` skips the built-in edit and still triggers `onEnd`.
  Coordinate the custom edit with any cleanup in `onEnd`.

  `renderView` throws `ViewLimitError` for the limits checked by `validateView`,
  such as row counts and total V2 text length. Builders and Discord delivery
  may reject other constraints, such as V1 message content length. The
  collector logs failed updates and idle edits.

  Persistent paginator clicks in both layouts acknowledge immediately before
  fetching. A page that fails validation leaves the message unchanged.
- 0b73e12: Every reply path now sends a `View`, in either layout: a bot answers in V1 or
  Components V2 with the same call, and a V2 `Presenter` turns every kernel reply
  (failures, guard denials, disabled or unavailable modules, the "restarting"
  answer) into Components V2. The default presenter's embeds are unchanged.

  ## Breaking change: migration

  | Symbol | Old import | New import |
  |---|---|---|
  | `sendEmbed(interaction, embed, ephemeral, logger)` | `@azurioh/discord-kernel/discord/command/send-embed` (subpath removed) | `sendView(interaction, { embeds: [embed] }, { ephemeral }, logger)` at `@azurioh/discord-kernel/discord/command/send-view` |
  | `moduleDisabledEmbed` (returned an `EmbedBuilder`) | not public | `moduleDisabledView` at `@azurioh/discord-kernel/discord/settings/module-disabled-view`, returns a `View` |
  | `moduleUnavailableEmbed` (returned an `EmbedBuilder`) | `@azurioh/discord-kernel/discord/settings/module-unavailable-embed` (subpath removed) | `moduleUnavailableView` at `@azurioh/discord-kernel/discord/settings/module-unavailable-view`, returns a `View` |
  | `Presenter` methods (returned an `EmbedBuilder`) | `@azurioh/discord-kernel/discord/presenter` | same import; each method returns a `View`: wrap a returned embed as `{ embeds: [embed] }` |
  | `createDefaultPresenter` | `@azurioh/discord-kernel/discord/default-presenter` | same import; its presenter methods return `{ embeds: [embed] }`, with the same embeds as 2.x |
  | `Context.reply(embed)` | `@azurioh/discord-kernel/discord/command/context` | same import; `reply(view)`: rewrite `ctx.reply(embed)` as `ctx.reply({ embeds: [embed] })` |

  Also note: guard denials, the unknown-subcommand answer and component denials
  now go through `sendView` like every other kernel reply. A failed delivery is
  logged. A limit violation caught by `validateView` throws `ViewLimitError`
  before delivery, and later builder failures also propagate from rendering.

### Minor Changes

- 96d5fb9: Add `View`, one data type for a message in either layout: a V1 view (`content`,
  `embeds`, `rows`) or a Components V2 view (`components`: `text`, `container`,
  `section`, `separator`, `gallery`, `file`, `buttons`, `select` nodes), at
  `discord/view/view`. `renderView` at `discord/view/render-view` validates a view,
  compiles it to discord.js builders and sets its flags (`IsComponentsV2`,
  `Ephemeral`), returning `RenderedMessage` (any send kind) or `RenderedReply`
  (when `ephemeral` may be set: reply and follow-up only).

  Limits live at `discord/view/view-limits` (`MAX_V2_COMPONENTS`,
  `MAX_V2_TEXT_CHARACTERS`, `MAX_SECTION_TEXTS`, `MAX_GALLERY_ITEMS`,
  `MAX_MEDIA_DESCRIPTION`, `MAX_ROW_BUTTONS`, `MAX_MESSAGE_ROWS`,
  `MAX_MESSAGE_EMBEDS`) and the errors `renderView` throws before any builder runs
  at `discord/view/view-errors` (`ViewLimitError`, `MissingAttachmentError`,
  `EmptyViewError`, `ViewLayoutSwitchError`).

  `AnySelectMenu` is added to `discord/interaction/select-menu` for use in
  `select` nodes.

## 2.0.0

### Major Changes

- a2e918e: `InteractiveMessagePayload` moved to its own module, to break an import cycle between the interactive message collector and `toMessageEditOptions`.
  
  ## Breaking change: migration
  
  | Symbol | Old import | New import |
  |---|---|---|
  | `InteractiveMessagePayload` (type) | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-payload` (still exported by `.../interactive-message`) |
  
  The type itself is unchanged, so changing the import is the whole migration.

### Minor Changes

- ad1b5a7: Create a bot from static or service-aware modules with shared settings, translation,
  presentation, guild gating, command/component/event routing and autocomplete. Deploy
  slash and context-menu commands through an injectable transport without starting the bot.
  
  New public subpaths: `bot/create-bot`, `bot/assemble-modules`, `bot/bot-errors`,
  `module/module-context`, `discord/command/command-deploy-rest` and
  `discord/command/in-memory-deploy-rest`. Existing settings entry points stay unchanged.
- aeb0c78: Start bots in order: connect databases, migrate, await gateway readiness, set up
  modules and schedule their jobs. Expose lifecycle state and an idempotent `stop()`
  that tears down ready modules, closes resources and flushes within one shutdown
  budget, returning a complete `StopReport`.
  
  Handle signals and crashes through an injectable `ProcessLike` port and its
  in-memory twin. Track module availability independently of guild toggles; failed
  optional setup disables every owned handler and job. Localize unavailable-module
  and restarting replies with the new `core.lifecycle.*` catalog keys.
  
  Stopping during startup prevents remaining startup steps and job registration;
  the interrupted `start()` resolves after cleanup. Ordinary startup failures still
  reject with the original error after cleanup. Existing public subpaths remain
  available; new lifecycle and availability modules have explicit public subpaths,
  including `bot/bot-lifecycle-options`.
- 1b25a43: An in-memory twin for every port, contract suites for the stateful ones, and a default presenter.
  
  Every port interface is now tagged `@port` in its JSDoc, and a test fails when a tagged port has no twin. Twins are plain code (no test framework import), so a bot's tests use them with any runner, and a bot that needs no persistence can run on them.
  
  ## New public subpaths
  
  | Subpath | Exports |
  |---|---|
  | `@azurioh/discord-kernel/in-memory-logger` | `createInMemoryLogger`, `InMemoryLogger`, `LogEntry`: every entry kept, children append to the same `entries` |
  | `@azurioh/discord-kernel/authz/in-memory-authorizer` | `createInMemoryAuthorizer(initial?)` |
  | `@azurioh/discord-kernel/authz/testing` | `runAuthorizerContract(name, factory, { describe, it, expect })` |
  | `@azurioh/discord-kernel/persistence/migration-runner` | the `MigrationRunner` port, `Migration`, `MigrationReport` |
  | `@azurioh/discord-kernel/persistence/in-memory-migration-runner` | `createInMemoryMigrationRunner(migrations)` |
  | `@azurioh/discord-kernel/persistence/testing` | `runMigrationRunnerContract(name, factory, { describe, it, expect })` |
  | `@azurioh/discord-kernel/persistence/in-memory-database` | `createInMemoryDatabase(driver?)`, `InMemoryDatabase` (`connected`, `connectCount`, `closeCount`, `failOnConnect`) |
  | `@azurioh/discord-kernel/scheduler/in-memory-scheduler` | `createInMemoryScheduler(logger?)`, `InMemoryScheduler` (`jobs`, `run(name)`): same validation and logs as `CronScheduler`, nothing runs by timer |
  | `@azurioh/discord-kernel/discord/default-presenter` | `createDefaultPresenter(translator)`: titles from `CORE_MESSAGES`, colours from `EMBED_COLORS`, incident footer |
  | `@azurioh/discord-kernel/discord/in-memory-channel-exporter` | `createInMemoryChannelExporter(outcome?)`, `InMemoryChannelExporter` (`exports`) |
  | `@azurioh/discord-kernel/discord/interaction/fixed-locale-resolver` | `createFixedLocaleResolver(locale)` |
  | `@azurioh/discord-kernel/testing/contract-runner` | `DescribeFn`, `ItFn`, `ExpectFn`, `ContractAssertion`, shared by every contract suite |
  
  Also added:
  
  - `@azurioh/discord-kernel/settings` exports `createInMemoryModuleGate(disabled?)` and `InMemoryModuleGate` (`disable`, `enable`), the twin of `ModuleGate`.
  - `@azurioh/discord-kernel/scheduler/errors` exports `UnknownJobError`, thrown by `InMemoryScheduler.run` for a name no job carries.
  
  No symbol moved: `@azurioh/discord-kernel/settings/testing` still exports `DescribeFn`, `ItFn`, `ExpectFn` and `ContractAssertion`.
- 778d2ef: Add `promptModal`, `PromptableModal`, `ModalPromptResult`, and the five-minute
  `MODAL_PROMPT_TIMEOUT_MS` default at `discord/interaction/prompt-modal`, plus
  `ModalPromptError` at `discord/interaction/prompt-modal-errors`. Modal prompts
  isolate concurrent openings and members, return dismissed on collector timeout,
  and propagate other errors.
  
  The settings editor now uses the shared prompt and logs modal show/collect
  failures with the field or group key instead of silently swallowing them.
  Members still see the unchanged screen on failure; timeouts remain unlogged.

## 1.0.0

### Major Changes

- 114b795: Module settings, and a cleaner public surface.
  
  This is a **major** release: a few symbols published in 0.1.0 moved to their own module (or were removed), so their old deep import paths no longer resolve them. Every module path of 0.1.0 still exists; only the symbols below moved. Each move keeps the same signature, so changing the import is the whole migration.
  
  ## Breaking changes: migration
  
  | Symbol | Old import (0.1.0) | New import |
  |---|---|---|
  | `Choice` (type) | `@azurioh/discord-kernel/discord/command/options` | `@azurioh/discord-kernel/settings` |
  | `allRequired` | `@azurioh/discord-kernel/discord/command/options` | `@azurioh/discord-kernel/discord/command/all-required` |
  | `sendEmbed` | `@azurioh/discord-kernel/discord/command/context` | `@azurioh/discord-kernel/discord/command/send-embed` (now accepts any `CommandInteraction`) |
  | `routeKey` | `@azurioh/discord-kernel/discord/command/create-command` | `@azurioh/discord-kernel/discord/command/route-key` |
  | `openToAnyone`, `requiresPermissions`, `checkedByHandler` | `@azurioh/discord-kernel/discord/components/component-router` | `@azurioh/discord-kernel/discord/components/component-access` |
  | `createComponentHandler` | `@azurioh/discord-kernel/discord/components/component-router` | **removed**: it returned its argument unchanged. Pass the object directly, or write `{ ... } satisfies ComponentHandler` |
  | `toMessageEditOptions` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector` | `@azurioh/discord-kernel/discord/components/interactive-message/message-edit-options` (still exported by `.../interactive-message`) |
  | `createStateStore`, `StateStore` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector` | `@azurioh/discord-kernel/discord/components/interactive-message/state-store` (still exported by `.../interactive-message`) |
  | `textFieldValue`, `pickedFieldValue` | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor-fields` | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor-field-values` (still exported by `.../settings-editor`) |
  | `COLOR_ALIASES`, `MAX_COLOR_INPUT_LENGTH`, `registerColorAliases` | `@azurioh/discord-kernel/discord/ui/color-input` | `@azurioh/discord-kernel/discord/ui/color-aliases` |
  | `DISCORD_BLURPLE` | `@azurioh/discord-kernel/discord/ui/colors` | `@azurioh/discord-kernel/color` |
  
  Also note:
  
  - `package.json` `exports` now lists every public subpath explicitly instead of the `./*` wildcard. Every path published by 0.1.0 is still listed; a file that was never part of the API (a new internal module) is no longer importable.
  - `CORE_CATALOG` is typed as a `KeyedCatalog` of its own keys instead of the open `Catalog` type. It is still assignable to `Catalog`; only indexing it with an arbitrary string now needs a widening (`const catalog: Catalog = CORE_CATALOG`).
  
  ## Added
  
  - **Module settings** (`@azurioh/discord-kernel/settings`): declare a module's per-guild settings once with `defineSettings` and the `field.*` builders (`text`, `integer`, `number`, `boolean`, `enum`, `color`, `duration`, `channel`, `role`, `user`, `secret`, `list`, `toggles`), with values typed from the declaration.
  - **`SettingsService`** (`createSettingsService`): cached `get` with defaults, `getForSurface` (secrets reported as set or not, never revealed), `validate`, all-or-nothing `set` with every issue reported and optimistic concurrency (`ConflictError`), `reset`, a `settings.changed` notification on every write, and a registry that fails the boot on a duplicate id or an untranslated key.
  - **Discord settings screen**: `settingsEditorFromDeclaration` turns a declaration into `mountSettingsEditor` options, one control per field kind, within Discord's modal and card limits, saving through the service.
  - **`describe`**: a module's settings as a translated JSON Schema (draft 2020-12) for other surfaces such as a web dashboard.
  - **Suggestions**: `service.suggest` and `service.label` for static choices, dynamic searches (25 results, 2.5 s budget) and guild channels, roles and members, shared by autocomplete and the settings screen. **Strict** fields refuse a value their search does not know.
  - **Migrations**: a declaration's `version` and pure `migrate`, applied lazily on read and written back once; a failing migration or a record from a newer version is never overwritten.
  - **Storage port**: `SettingsStore` with an in-memory twin, and `runSettingsStoreContract` (`@azurioh/discord-kernel/settings/testing`), the runner-agnostic suite any database adapter must pass. `GuildDirectory` port with a discord.js implementation (`./discord/settings/discord-guild-directory`).
  - **System settings**: the kernel's own declaration (`registry.kernel`) with per-guild module toggles (`defaultEnabled` on `BotModule`) and the guild language.
  - **`ModuleGate`** (`createModuleGate`): routers (`CommandRouter`, `ComponentRouter`, `EventRouter`) skip a module disabled on a guild, with a translated reply; register handlers with their module name to gate them.
  - **`LocaleResolver`** port (`./discord/interaction/locale-resolver`) and `createGuildLocaleResolver` (`./discord/settings/guild-locale-resolver`): every kernel reply follows the member's locale, then the guild's language setting, then the guild's Discord locale.
  - **`requireConfigured`** (`./discord/settings/require-configured`): a guard that blocks a command or component until its module's required settings are set, telling administrators which ones are missing; `service.status` reports them.
  - `BotModule` gains optional `settings`, `label` and `defaultEnabled`; guards can be typed over any interaction (`Guard<I>`) and receive the runtime; components accept a `guard`.
