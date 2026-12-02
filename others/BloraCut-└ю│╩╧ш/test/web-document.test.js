import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleWorkbenchDocument, PANEL_NAMES } from '../src/api/web-assets/document.js';

test('document assembly replaces each panel placeholder once in shell order', () => {
  const template = PANEL_NAMES.map((name) => `{{${name.toUpperCase()}_PANEL}}`).join('|');
  const panels = Object.fromEntries(PANEL_NAMES.map((name) => [name, `<section>${name}</section>`]));
  assert.equal(assembleWorkbenchDocument(template, panels), PANEL_NAMES.map((name) => `<section>${name}</section>`).join('|'));
});

test('document assembly rejects missing, repeated and unknown placeholders', () => {
  const panels = Object.fromEntries(PANEL_NAMES.map((name) => [name, `<section>${name}</section>`]));
  assert.throws(() => assembleWorkbenchDocument('{{ASSETS_PANEL}}', panels), /Expected one document placeholder/);
  assert.throws(() => assembleWorkbenchDocument('{{ASSETS_PANEL}}|{{ASSETS_PANEL}}', panels), /Expected one document placeholder/);
  const validShell = PANEL_NAMES.map((name) => `{{${name.toUpperCase()}_PANEL}}`).join('|');
  assert.throws(() => assembleWorkbenchDocument(`${validShell}|{{MISSING_PANEL}}`, panels), /Unknown document placeholder/);
  assert.throws(() => assembleWorkbenchDocument(PANEL_NAMES.map((name) => `{{${name.toUpperCase()}_PANEL}}`).join('|'), { ...panels, preview: undefined }), /Missing panel document/);
});
