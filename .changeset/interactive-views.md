---
"@azurioh/discord-kernel": major
---

Interactive messages, paginators and the settings editor render a `View`, in
either layout: a paginator's pages, an interactive message's renders and a
persistent paginator's pages can be Components V2 as well as V1. The ended
render disables every button and select in both layouts, and an update going
from a Components V2 message back to V1 throws `ViewLayoutSwitchError` before
anything is sent (V1 → V2 is allowed). `createCard` is removed: a card is now a
`container` node. `IsComponentsV2` is set by `renderView` alone.

## Breaking change: migration

| Symbol | Old import | New import |
|---|---|---|
| `createCard`, `Card`, `CardDef`, `CardBlock`, `CardImage` | `@azurioh/discord-kernel/discord/ui/card` (subpath removed) | a `container` node and `MediaItem` at `@azurioh/discord-kernel/discord/view/view`; see the table below |
| `MAX_CARD_COMPONENTS`, `MAX_CARD_TEXT_CHARACTERS` | `@azurioh/discord-kernel/discord/ui/card` | `MAX_V2_COMPONENTS`, `MAX_V2_TEXT_CHARACTERS` at `@azurioh/discord-kernel/discord/view/view-limits` |
| `CardEntryAccessory<S>` | `@azurioh/discord-kernel/discord/ui/card` | `SectionNode<S>["accessory"]` at `@azurioh/discord-kernel/discord/view/view`; use a `text` node for entries without an accessory |
| `CardSelectMenu` | `@azurioh/discord-kernel/discord/ui/card` | `AnySelectMenu` at `@azurioh/discord-kernel/discord/interaction/select-menu` |
| `InteractiveMessagePayload` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-payload` (subpath removed), `…/interactive-message` | `View` at `@azurioh/discord-kernel/discord/view/view`, also re-exported by `…/interactive-message` |
| `DisabledInteractiveMessageComponents` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector`, `…/interactive-message` | none: the collector's ended render is `renderView(view.render(state), { state, disabled: true })` |
| `toMessageEditOptions(payload, attachments, state)` | `@azurioh/discord-kernel/discord/components/interactive-message/message-edit-options` (subpath removed), `…/interactive-message` | `renderView(view, { state, attachments })` at `@azurioh/discord-kernel/discord/view/render-view` |
| `PaginatorPayload` | `@azurioh/discord-kernel/discord/components/paginator/paginator-view` | `View<PageState>` at `@azurioh/discord-kernel/discord/view/view`, also re-exported by `…/paginator` |
| `InteractiveView<S>` (`render → InteractiveMessagePayload<S>`, `disabledControls(state)`) | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector` | same import; `render(state)` returns a `View<S>`; drop `disabledControls` |
| `InteractiveMessageCollectorDeps<S>` | `@azurioh/discord-kernel/discord/components/interactive-message/interactive-message-collector` | same import; states the new required `layout` (`"v1"` or `"v2"`, the layout the message was sent in: `viewLayout(view)` at `@azurioh/discord-kernel/discord/view/view-layout`) |
| `PaginatorRender<T>` (returned an `EmbedBuilder`) | `@azurioh/discord-kernel/discord/components/paginator/paginator-view` | same import; returns a `View<PageState>`: rewrite `embed` as `{ embeds: [embed] }`. The paginator appends its navigation row (V1: after `rows`; V2: a `buttons` node after `components`) |
| `PersistentPage` (`{ embed; pageCount }`) | `@azurioh/discord-kernel/discord/components/persistent-paginator` | same import; `{ view; pageCount }`: rewrite `embed` as `view: { embeds: [embed] }` |
| `PersistentPaginator.render(page)` (resolved to `PaginatorPayload`) | `@azurioh/discord-kernel/discord/components/persistent-paginator` | same import; resolves to the rendered message (`RenderedMessage`), ready for `reply` or `editReply` |
| `SettingsEditorCardChrome.preview` / `extraBlocks` (returned `CardBlock`s) | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor.view` | same import; return container children (`ContainerChild`), per the table below |
| `SettingsEditorEmbedsChrome.extraRows` (returned `ActionRowBuilder`s) | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor.view` | same import; returns `buttons` / `select` row nodes (`ViewRow`) |
| `SettingsEditorRow` (an `ActionRowBuilder`) | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor.view` | same import; `SettingsEditorRow<S, A>` is a row node typed to the editor state |
| `createCardEditorView` | `@azurioh/discord-kernel/discord/components/settings-editor/settings-editor-card.view` | same import and signature; renders a `container` node |

### Card block → container child

| 2.x card block | 3.0 container child |
|---|---|
| `{ kind: "text", content }` | `{ type: "text", content }` |
| `{ kind: "entry", title, lines, action }` | `{ type: "section", texts: [\`**${title}**\n${lines.join("\n")}\`], accessory: { button: action } }` |
| `{ kind: "entry", title, lines, thumbnail }` | `{ type: "section", texts: [...], accessory: { thumbnail: { url: thumbnail } } }` |
| `{ kind: "entry", title, lines }` (no accessory) | `{ type: "text", content: \`**${title}**\n…\` }` |
| `{ kind: "controls", buttons }` | `{ type: "buttons", buttons }` |
| `{ kind: "select", menu }` | `{ type: "select", menu }` |
| `{ kind: "separator", spacing, divider }` | `{ type: "separator", spacing, divider }` |
| `{ kind: "gallery", images }` | `{ type: "gallery", items: images }` |
| `createCard({ accent, blocks })` sent with `layout: "card"` | `{ components: [{ type: "container", accent, children }] }` |

An entry without `lines` keeps its bare title: `**${title}**`.

Also note: the ended render of an interactive message (and so of a paginator
or a settings screen) states no files, so the message keeps its attachments;
a view over a Discord limit now throws `ViewLimitError` from every render,
the first one included.

Persistent paginator clicks on Components V2 messages fetch and validate
the page before acknowledgment. A slow fetch can exceed Discord's
three-second deadline, including when a stale page number requires a second
fetch. V1 messages still acknowledge before fetching.
