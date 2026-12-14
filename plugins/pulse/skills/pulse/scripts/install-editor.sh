#!/bin/sh
# Installs colours and Format Document for .pulse files into the VS Code this terminal belongs to,
# also inside a dev container. Then run "Developer: Reload Window".
set -e
vsix="$(cd "$(dirname "$0")/../assets" && pwd)/pulse-language.vsix"

if code --list-extensions >/dev/null 2>&1; then
  code --install-extension "$vsix" --force
  exit
fi
# Without a VS Code window's terminal, a container still has the server's own command.
server="$(ls -t "$HOME"/.vscode-server/bin/*/bin/code-server 2>/dev/null | head -n 1)"
if [ -z "$server" ]; then
  echo "No VS Code found here. Install it by hand: Extensions panel > ... > Install from VSIX: $vsix" >&2
  exit 1
fi
"$server" --install-extension "$vsix" --force
