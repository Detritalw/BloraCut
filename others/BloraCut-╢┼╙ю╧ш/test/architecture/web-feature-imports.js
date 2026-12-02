import path from 'node:path';

export function webFeatureSiblingImports(specifiers, file, featuresDirectory, panelNames) {
  return specifiers.flatMap((specifier) => {
    if (specifier.startsWith('/features/')) return [specifier.slice('/features/'.length)];
    if (!specifier.startsWith('.')) return [];
    const target = path.resolve(path.dirname(file), specifier);
    return [path.relative(featuresDirectory, target).split(path.sep).join('/')];
  }).filter((imported) => panelNames.has(imported));
}
