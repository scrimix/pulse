'use strict';
const vscode = require('vscode');
const { formatPulse, PulseFormatError, COLOURS, coloured } = require('./out/format.js');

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

function activate(context) {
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
