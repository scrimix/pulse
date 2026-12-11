# Pulse syntax highlighting for VS Code

Registers `.pulse` files (system, layout and scenario files) as the Pulse language and highlights:

- declarations (`entity`, `node`, `device`, `knowledge`, `module`, `message`, `constraint`, `scenario … extends …`, `action`, `area`) with their names
- scenario steps (`Module[label]: when … after … => …`), `=>` arrows, `$bindings`, durations (`50ms`, `1.2s`)
- formulas: `forall`, `exists`, `let … in`, `is prefix of`, `first time`, logic, comparisons (`~=`), calls, member access
- PascalCase names (kinds, modules, messages, instances) vs lowercase (fields, nodes, symbols)

## Install

The dev container installs it on every attach (`postAttachCommand`). After changing the grammar or the formatter, from the repository root:

```sh
pnpm editor
```

Then run **Developer: Reload Window**.

For grammar development, open this folder in VS Code and press **F5** to start an Extension Development Host.

## Formatting

**Format Document** (Shift+Alt+F) and format-on-save use the repository formatter (`src/language/format.ts`), copied with the shared lexer into `out/format.js` by `node build.mjs` during packaging. Rebuild and reinstall after changing the formatter. On a syntax error the file is left unchanged and the reason appears in the status bar.

From the command line: `pnpm format` (rewrite) or `pnpm format --check`.
