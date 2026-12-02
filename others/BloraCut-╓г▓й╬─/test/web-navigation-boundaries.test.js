import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { moduleSpecifiers, sourceRoot } from './architecture/source-scanner.js';

test('project navigation depends on injected state and not on composition or feature modules', async () => {
  const navigator = path.join(sourceRoot, 'web/project-navigation.js');
  const source = await readFile(navigator, 'utf8');
  const specifiers = moduleSpecifiers(source);
  assert.equal(specifiers.some((specifier) => /(?:^|\/)app\.js$/.test(specifier)), false);
  assert.equal(specifiers.some((specifier) => /(?:^|\/)project-state\.js$/.test(specifier)), false);
  assert.equal(specifiers.some((specifier) => /\/features\//.test(specifier)), false);
  assert.match(source, /setProject/);
  assert.doesNotMatch(source, /renderAssets\(|renderTimeline\(|renderTracks\(/);
  assert.equal(/\blet\s+(?:activeProject|currentProject|projectState)\b/.test(source), false);
});
