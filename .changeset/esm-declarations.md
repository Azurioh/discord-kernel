---
"@azurioh/discord-kernel": patch
---

Ship native ESM entry points and declarations that resolve the ESM types from
discord.js. Both module formats use the same CommonJS implementation. ESM
default imports are typed as the module's exports object.
