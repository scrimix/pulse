'use strict';
const { existsSync, readFileSync } = require('node:fs');
const vscode = require('vscode');
const { formatPulse, PulseFormatError, COLOURS, coloured, definitionAt } = require('./out/format.js');

// Every word gets its colour from the rule the Pulse player uses; the grammar only colours a file until this has run.
const kinds = Object.keys(COLOURS);
const typeOf = (kind) => `pulse${kind[0].toUpperCase()}${kind.slice(1)}`;
const legend = new vscode.SemanticTokensLegend(kinds.map(typeOf));
const colours = {
  provideDocumentSemanticTokens(document) {
    const tokens = new vscode.SemanticTokensBuilder(legend);
    for (const { at, text, colour } of coloured(document.getText())) {
      tokens.push(new vscode.Range(document.positionAt(at), document.positionAt(at + text.length)), typeOf(colour));
    }
    return tokens.build();
  },
};

// Ctrl+click on a name. A file that is open is read as it stands in the editor, saved or not.
const definitions = {
  provideDefinition(document, position) {
    const pathOf = (uri) => uri.fsPath.replaceAll('\\', '/');
    const read = (file) => vscode.workspace.textDocuments.find((open) => pathOf(open.uri) === file)?.getText()
      ?? (existsSync(file) ? readFileSync(file, 'utf8') : undefined);
    const found = definitionAt(pathOf(document.uri), position.line + 1, position.character + 1, read);
    if (!found) return undefined;
    const start = new vscode.Position(found.line - 1, found.column - 1);
    return new vscode.Location(vscode.Uri.file(found.file), new vscode.Range(start, start.translate(0, found.length)));
  },
};

function activate(context) {
  context.subscriptions.push(vscode.languages.registerDefinitionProvider('pulse', definitions));
  context.subscriptions.push(vscode.languages.registerDocumentSemanticTokensProvider('pulse', colours, legend));
  context.subscriptions.push(vscode.languages.registerDocumentFormattingEditProvider('pulse', {
    provideDocumentFormattingEdits(document) {
      const source = document.getText();
      let formatted;
      try {
        formatted = formatPulse(source);
      } catch (error) {
        if (!(error instanceof PulseFormatError)) throw error;
        vscode.window.setStatusBarMessage(`Pulse: cannot format, ${error.message}`, 8000);
        return [];
      }
      if (formatted === source) return [];
      const all = new vscode.Range(document.positionAt(0), document.positionAt(source.length));
      return [vscode.TextEdit.replace(all, formatted)];
    },
  }));
}

module.exports = { activate, deactivate() {} };
