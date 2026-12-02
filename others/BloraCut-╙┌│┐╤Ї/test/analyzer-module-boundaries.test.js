import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, sourceFiles, sourceRoot } from './architecture/source-scanner.js';

test('production analyzer does not depend on experimental prototype algorithms', async () => {
  const analyzerFiles = await sourceFiles(path.join(sourceRoot, 'core/analyzer'));
  const analyzerFacade = await readFile(path.join(sourceRoot, 'core/analyzer.js'), 'utf8');
  for (const file of analyzerFiles) {
    const source = await readFile(file, 'utf8');
    assert.equal(moduleSpecifiers(source).some((specifier) => /group-prototypes/.test(specifier)), false, `${path.relative(sourceRoot, file)} imports experimental prototype algorithms`);
  }
  assert.equal(moduleSpecifiers(analyzerFacade).some((specifier) => /group-prototypes/.test(specifier)), false);
});

test('analyzer compatibility facade exposes only its supported public API', async () => {
  const facade = await import('../src/core/analyzer.js');
  assert.deepEqual(Object.keys(facade).sort(), ['AnalysisError', 'createAnalyzer', 'measureRgb24'].sort());
});
