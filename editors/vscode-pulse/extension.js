'use strict';
const vscode = require('vscode');
const { formatPulse, PulseFormatError, thingsIn } = require('./out/format.js');

// Things of the world (Mia, Lamp) stand where modules do (`Mia -> …`, `… -> Catalog`): the grammar cannot tell them apart.
const legend = new vscode.SemanticTokensLegend(['variable'], ['readonly']);
const things = {
  provideDocumentSemanticTokens(document) {
    const names = thingsIn(document.getText());
    const tokens = new vscode.SemanticTokensBuilder(legend);
    for (let line = 0; line < document.lineCount; line++) {
      const { text } = document.lineAt(line);
      // Not in comments, strings, or as the name of a story.
      for (const m of text.matchAll(/\/\/.*|"(?:\\.|[^"\\])*"|\b(?:story|scenario|extends)\s+\w+|(?<!\.)\b[A-Z]\w*/g)) {
        if (names.has(m[0])) tokens.push(new vscode.Range(line, m.index, line, m.index + m[0].length), 'variable', ['readonly']);
      }
    }
    return tokens.build();
  },
};

function activate(context) {
  context.subscriptions.push(vscode.languages.registerDocumentSemanticTokensProvider('pulse', things, legend));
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
