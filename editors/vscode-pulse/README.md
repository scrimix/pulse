# Pulse syntax highlighting for VS Code

Registers `.pulse` files (system, layout and scenario files) as the Pulse language and highlights:

- declarations (`material`, `place`, `device`, `knowledge`, `module`, `message`, `constraint`, `scenario … extends …`, `action`, `area`) with their names
- scenario steps (`Module[label]: when … after … => …`), `=>` arrows, `$bindings`, durations (`50ms`, `1.2s`)
- formulas: `forall`, `exists`, `let … in`, `is prefix of`, `first time`, logic, comparisons (`~=`), calls, member access
- PascalCase names (kinds, modules, messages, instances) vs lowercase (fields, places, symbols)

## Install

From the repository root:

```sh
cd editors/vscode-pulse
npx --yes @vscode/vsce package --allow-missing-repository --skip-license -o pulse-language.vsix
code --install-extension pulse-language.vsix --force
```

Then run **Developer: Reload Window**. Re-run both commands after changing the grammar.

For grammar development, open this folder in VS Code and press **F5** to start an Extension Development Host.

## Formatting

**Format Document** (Shift+Alt+F) and format-on-save use the repository formatter (`src/language/format.ts`), copied with the shared lexer into `out/format.js` by `node build.mjs` during packaging. Rebuild and reinstall after changing the formatter. On a syntax error the file is left unchanged and the reason appears in the status bar.

From the command line: `pnpm format` (rewrite) or `pnpm format --check`.
