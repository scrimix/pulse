'use strict';
const vscode = require('vscode');
const { formatPulse, PulseFormatError } = require('./out/format.js');

function activate(context) {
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
