const ROOT_ASSETS = new Set(['/preview-controller.js', '/bgm-preview-controller.js', '/project-navigation.js', '/composition.js', '/app.js', '/styles.css']);
const DIRECTORIES = new Set(['analysis', 'assets', 'export', 'features', 'lib', 'panels', 'preview', 'proposals', 'review', 'styles', 'timeline']);
const MODULE_NAME = /^[a-z-]+\.(?:html|js|css)$/;

export function resolveWebAsset(pathname, webRoot) {
  if (!ROOT_ASSETS.has(pathname)) {
    const match = /^\/([a-z-]+)\/([a-z-]+\.(?:html|js|css))$/.exec(pathname);
    if (!match || !DIRECTORIES.has(match[1]) || !MODULE_NAME.test(match[2]) || (match[2].endsWith('.css') && match[1] !== 'lib' && match[1] !== 'features' && match[1] !== 'styles') || (match[2].endsWith('.html') && match[1] !== 'panels') || (match[1] === 'panels' && !match[2].endsWith('.html')) || (['analysis', 'assets', 'export', 'preview', 'proposals', 'review', 'timeline'].includes(match[1]) && !match[2].endsWith('.js'))) return null;
  }
  if (pathname.includes('..') || pathname.includes('%') || pathname.includes('\\')) return null;
  const relative = pathname.slice(1);
  const assetUrl = new URL(relative, webRoot);
  return { relative, assetUrl };
}
