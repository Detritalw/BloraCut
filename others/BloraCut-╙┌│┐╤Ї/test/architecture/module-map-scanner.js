import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const testRoot = path.join(root, 'test');
export const sourceRoot = path.join(root, 'src');
export const scriptRoot = path.join(root, 'scripts');
export const githubRoot = path.join(root, '.github');
export const collaborationRoots = ['docs', 'PLANS', '.github'];
export const collaborationFiles = ['package.json', 'package-lock.json', 'README.md', 'scripts/check.js'];
const publicAssetExtensions = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp', '.ico', '.woff', '.woff2', '.ttf', '.otf']);

async function collect(directory, include) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collect(file, include));
    else if (include(file, entry.name)) files.push(file);
  }
  return files;
}

export const listJavaScriptFiles = (directory) => collect(directory, (_file, name) => name.endsWith('.js'));
const isTestHelper = (file) => file.startsWith('test/') && file.split('/').includes('helpers');
export async function fixtureConsumers(files, rootDirectory = root) {
  const consumers = new Map();
  for (const file of files) {
    const source = await readFile(file, 'utf8');
    for (const match of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]*\/helpers\/[^'"]+\.js)['"]/g)) {
      const helper = path.posix.normalize(path.posix.join(path.posix.dirname(path.relative(rootDirectory, file).split(path.sep).join('/')), match[1]));
      if (!isTestHelper(helper)) continue;
      if (!consumers.has(helper)) consumers.set(helper, []);
      consumers.get(helper).push(path.relative(rootDirectory, file).split(path.sep).join('/'));
    }
  }
  return consumers;
}
export const listSourceFiles = (directory) => collect(directory, (_file, name) => name.endsWith('.js') || name.endsWith('.css') || name.endsWith('.html') || publicAssetExtensions.has(path.extname(name).toLowerCase()));
export const listCollaborationFiles = (directory) => collect(directory, (_file, name) => name.endsWith('.yml') || name.endsWith('.yaml') || name === 'pull_request_template.md');
export const listCollaborationDocuments = (directory) => collect(directory, (_file, name) => ['.md', '.mdc', '.txt'].some((extension) => name.endsWith(extension)));

export function matchesModulePattern(pattern, file) {
  const expression = [...pattern].map((character) => {
    if (character === '{') return '(?:';
    if (character === '}') return ')';
    if (character === ',') return '|';
    return character.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('');
  return new RegExp(`^${expression}$`).test(file);
}

export function matchesSourcePattern(pattern, file) {
  if (pattern.endsWith('/**')) return file.startsWith(`${pattern.slice(0, -3)}/`);
  if (pattern.endsWith('/*')) return path.posix.dirname(file) === pattern.slice(0, -2);
  if (pattern.includes('{')) return matchesModulePattern(pattern, file);
  if (pattern.includes('*')) {
    const [prefix, suffix] = pattern.split('*');
    return file.startsWith(prefix) && file.endsWith(suffix);
  }
  return pattern === file;
}

export function ownerDeclarations(map, roots) {
  return map.split('\n').filter((line) => line.startsWith('| ')).map((line, ownerIndex) => ({
    ownerIndex,
    paths: line.split('`').filter((_, index) => index % 2 === 1).filter((candidate) => roots.some((prefix) => candidate.startsWith(prefix))),
  }));
}

export function assertUniqueOwners(assert, files, declarations, matches) {
  const ownersByFile = new Map(files.map((file) => [file, declarations.filter(({ paths }) => paths.some((pattern) => matches(pattern, file)))]));
  const unassigned = [...ownersByFile].filter(([, owners]) => owners.length === 0).map(([file]) => file);
  const duplicates = [...ownersByFile].filter(([, owners]) => owners.length > 1).map(([file, owners]) => `${file} (${owners.length} owners)`);
  const stale = declarations.flatMap(({ paths }) => paths.filter((pattern) => !files.some((file) => matches(pattern, file))));
  assert.deepEqual(unassigned, [], `unassigned paths: ${unassigned.join(', ')}`);
  assert.deepEqual(duplicates, [], `paths assigned to multiple owners: ${duplicates.join(', ')}`);
  assert.deepEqual(stale, [], `module map references missing paths: ${stale.join(', ')}`);
}

export function assertDisjointOwnerScopes(assert, files, declarations, matches) {
  const conflicts = files.flatMap((file) => {
    const owners = declarations.filter(({ paths }) => paths.some((pattern) => matches(pattern, file)));
    return owners.length > 1 ? [`${file}: owner rows ${owners.map(({ ownerIndex }) => ownerIndex + 1).join(', ')}`] : [];
  });
  assert.deepEqual(conflicts, [], `overlapping owner scopes: ${conflicts.join('; ')}`);
}
