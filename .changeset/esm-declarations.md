---
"@azurioh/discord-kernel": patch
---

Ship native ESM entry points and declarations that resolve the ESM types from
discord.js. Both module formats use the same CommonJS implementation.

TypeScript consumers using NodeNext ESM should use named imports or namespace
imports. Default imports still work at runtime, but TypeScript no longer accepts
them for these entry points.
