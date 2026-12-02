import { access, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const sourceRoot = fileURLToPath(new URL('../../src/', import.meta.url));
const MODULE_SPECIFIER = /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"]([^'"]+)['"]/g;

export const moduleSpecifiers = (source) => [...source.matchAll(MODULE_SPECIFIER)].map((match) => match[1]);
export const relativeImports = (source) => moduleSpecifiers(source).filter((specifier) => specifier.startsWith('.'));

export async function resolveRelativeImport(file, specifier) {
  const target = path.resolve(path.dirname(file), specifier);
  const candidates = path.extname(target) ? [target] : [`${target}.js`, path.join(target, 'index.js')];
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {}
  }
  return null;
}

export async function sourceFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await sourceFiles(file));
    else if (entry.name.endsWith('.js')) files.push(file);
  }
  return files;
}
