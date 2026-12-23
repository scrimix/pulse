'use strict';
const { existsSync, readFileSync } = require('node:fs');
const vscode = require('vscode');
const { formatPulse, PulseFormatError, COLOURS, coloured, thingsIn, valuesIn, filesSeenWith, definitionAt, referencesTo } = require('./out/format.js');

// Every word gets its colour from the rule the Pulse player uses; the grammar only colours a file until this has run.
const kinds = Object.keys(COLOURS);
const typeOf = (kind) => `pulse${kind[0].toUpperCase()}${kind.slice(1)}`;
const legend = new vscode.SemanticTokensLegend(kinds.map(typeOf));
const colours = {
  provideDocumentSemanticTokens(document) {
    const tokens = new vscode.SemanticTokensBuilder(legend);
    // The values of enums are declared in the system, which is another file.
    const read = reader();
    const values = valuesIn(filesSeenWith(pathOf(document.uri), read).map(read).join('\n'));
    for (const { at, text, colour } of coloured(document.getText(), thingsIn(document.getText()), values)) {
      tokens.push(new vscode.Range(document.positionAt(at), document.positionAt(at + text.length)), typeOf(colour));
    }
    return tokens.build();
  },
};

// Ctrl+click on a name goes to its definition, and on the definition itself VS Code shows where it is used.
const pathOf = (uri) => uri.fsPath.replaceAll('\\', '/');
/** Reads files for one question, each once. A file that is open is read as it stands in the editor, saved or not. */
function reader() {
  const texts = new Map(vscode.workspace.textDocuments.map((open) => [pathOf(open.uri), open.getText()]));
  return (file) => {
    if (!texts.has(file)) texts.set(file, existsSync(file) ? readFileSync(file, 'utf8') : undefined);
    return texts.get(file);
  };
}
const locationOf = ({ file, line, column, length }) => {
  const start = new vscode.Position(line - 1, column - 1);
  return new vscode.Location(vscode.Uri.file(file), new vscode.Range(start, start.translate(0, length)));
};
const definitions = {
  provideDefinition(document, position) {
    const found = definitionAt(pathOf(document.uri), position.line + 1, position.character + 1, reader());
    return found && locationOf(found);
  },
};
const references = {
  async provideReferences(document, position) {
    const files = (await vscode.workspace.findFiles('**/*.pulse', '**/node_modules/**')).map(pathOf);
    return referencesTo(pathOf(document.uri), position.line + 1, position.character + 1, files, reader()).map(locationOf);
  },
};

function activate(context) {
  context.subscriptions.push(vscode.languages.registerDefinitionProvider('pulse', definitions));
  context.subscriptions.push(vscode.languages.registerReferenceProvider('pulse', references));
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
