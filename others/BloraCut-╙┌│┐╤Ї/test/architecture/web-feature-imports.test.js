import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { moduleSpecifiers } from './source-scanner.js';
import { webFeatureSiblingImports } from './web-feature-imports.js';

test('feature sibling import scanner recognizes relative and browser-root specifiers', () => {
  const featuresDirectory = path.resolve('src/web/features');
  const file = path.join(featuresDirectory, 'assets.js');
  const panelNames = new Set(['assets.js', 'timeline.js', 'export.js']);
  const specifiers = moduleSpecifiers(`import './timeline.js'; import '/features/export.js'; import '../features/export.js'; import '../lib/dom.js';`);
  assert.deepEqual(webFeatureSiblingImports(specifiers, file, featuresDirectory, panelNames), ['timeline.js', 'export.js', 'export.js']);
});

test('domain-to-root resolution detects nested imports back to root controllers', () => {
  const domainDirectory = path.resolve('src/web/preview');
  const file = path.join(domainDirectory, 'clip', 'adapter.js');
  const specifiers = moduleSpecifiers(`import '../../preview-controller.js'; import '../timeline-clock.js';`);
  const webRoot = path.resolve('src/web');
  const resolved = specifiers.map((specifier) => path.relative(webRoot, path.resolve(path.dirname(file), specifier)).split(path.sep).join('/'));
  assert.deepEqual(resolved, ['preview-controller.js', 'preview/timeline-clock.js']);
  assert.equal(resolved.some((item) => item === 'preview-controller.js'), true);
});
