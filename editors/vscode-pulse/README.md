# Pulse syntax highlighting for VS Code

Registers `.pulse` files (system, layout and scenario files) as the Pulse language and highlights:

- declarations (`entity`, `node`, `device`, `knowledge`, `module`, `message`, `constraint`, `scenario … extends …`, `action`) with their names
- stories (`Ann -> PlaceOrder(AnnCart) -> Checkout`), `$bindings`, durations (`50ms`, `1.2s`, `4h`), moments and intervals (`12:45`, `12:53..13:20`)
- scenes (`play PrepareOrder(AnnOrder)`) and imports
- loops (`for (part, start) in [(Left01, 5s), (Right01, 35s)]`), with the things they make, and things known by a key (`Command[North, 12:45]`)
- formulas: `forall`, `exists`, `let … in`, `for 30d`, logic, comparisons (`~=`), calls, member access
- PascalCase names (kinds, modules, messages, instances) vs lowercase (fields, nodes, symbols)

The colours are those of the Pulse player, in every theme with "Dark" in its name; other themes use their own. Both come from `src/language/colours.ts`. The grammar only colours a file until the extension has started.

## Install

The dev container installs it on every attach (`postAttachCommand`). After changing the grammar or the formatter, from the repository root:

```sh
pnpm editor
```

Then run **Developer: Reload Window**.

For grammar development, open this folder in VS Code and press **F5** to start an Extension Development Host.

## Going to a definition

Ctrl+click (or F12) on a name opens where it is defined, also in another file: a scene in `play` or `import`, a message, a module, a thing, a story, a value of an enum, or the file in `import … from` and `scenarios for`. A thing that a scene makes is defined where it is given to the scene. Fields are not found.

Ctrl+click on the definition itself (or Shift+F12 on any of its names) lists where it is used, in all the `.pulse` files of the workspace.

## Formatting

**Format Document** (Shift+Alt+F) and format-on-save use the repository formatter (`src/language/format.ts`), copied with the shared lexer into `out/format.js` by `node build.mjs` during packaging. Rebuild and reinstall after changing the formatter. On a syntax error the file is left unchanged and the reason appears in the status bar.

From the command line: `pnpm format` (rewrite) or `pnpm format --check`.
