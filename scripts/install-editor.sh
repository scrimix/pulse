#!/bin/sh
# Packages the Pulse VS Code extension (highlighting and the formatter) and installs it into the VS
# Code attached to this container. Run by the dev container on every attach, and by hand
# (`pnpm editor`) after changing the grammar or the formatter; then Developer: Reload Window.
set -e
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root/editors/vscode-pulse"
"$root/node_modules/.bin/vsce" package --allow-missing-repository --skip-license -o pulse-language.vsix

# `code` needs the IPC socket of a VS Code window; outside one (a lifecycle command), use the
# server's own CLI.
if code --list-extensions >/dev/null 2>&1; then
  code --install-extension pulse-language.vsix --force
else
  server="$(ls -t "$HOME"/.vscode-server/bin/*/bin/code-server 2>/dev/null | head -n 1)"
  if [ -z "$server" ]; then
    echo "install-editor: no VS Code server in this container; run 'pnpm editor' from a VS Code terminal" >&2
    exit 1
  fi
  "$server" --install-extension pulse-language.vsix --force
fi
