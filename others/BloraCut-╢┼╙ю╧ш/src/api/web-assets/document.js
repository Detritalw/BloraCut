export const PANEL_NAMES = Object.freeze(['assets', 'preview', 'agent', 'timeline', 'export']);

export function assembleWorkbenchDocument(template, panels) {
  const replacements = new Map(PANEL_NAMES.map((name) => [`{{${name.toUpperCase()}_PANEL}}`, panels[name]]));
  const placeholders = [...template.matchAll(/\{\{[A-Z_]+\}\}/g)].map(([placeholder]) => placeholder);
  for (const placeholder of replacements.keys()) {
    if (placeholders.filter((candidate) => candidate === placeholder).length !== 1) throw new Error(`Expected one document placeholder: ${placeholder}`);
    if (typeof replacements.get(placeholder) !== 'string') throw new Error(`Missing panel document: ${placeholder}`);
  }
  for (const placeholder of placeholders) if (!replacements.has(placeholder)) throw new Error(`Unknown document placeholder: ${placeholder}`);
  return template.replace(/\{\{[A-Z_]+\}\}/g, (placeholder) => replacements.get(placeholder));
}
