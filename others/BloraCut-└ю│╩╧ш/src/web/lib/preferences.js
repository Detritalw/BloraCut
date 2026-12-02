export function createPreferences(storage = globalThis.localStorage) {
  function setPreference(key, value) { try { storage.setItem(key, String(value)); } catch {} }
  function getPreference(key, fallback) { try { return storage.getItem(key) ?? fallback; } catch { return fallback; } }
  const reserved = new Set(['bloracut-last-project']);
  function resetPreferences() {
    try {
      for (const key of Object.keys(storage)) if (key.startsWith('bloracut-') && !reserved.has(key)) storage.removeItem(key);
    } catch {}
  }
  return { setPreference, getPreference, resetPreferences };
}
